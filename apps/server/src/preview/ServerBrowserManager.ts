// oxlint-disable effecttsgo/node-builtin-import -- Server-hosted Chromium needs Node crypto and filesystem paths.
// oxlint-disable effecttsgo/global-date -- CDP callbacks run outside Effect's clock service.
// oxlint-disable effecttsgo/global-timers -- ffmpeg teardown timers run in CDP/child-process callbacks outside Effect.
// oxlint-disable effecttsgo/prefer-schema-over-json -- JSON byte sizing guards untrusted automation results.
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";

import {
  FILL_PREVIEW_VIEWPORT,
  PreviewBrowserUnavailableError,
  type PreviewAutomationRecordingArtifact,
  type PreviewAutomationRecordingStatus,
  type PreviewCloseInput,
  type PreviewFrameEvent,
  type PreviewInputEvent,
  type PreviewPickElementInput,
  type PreviewRefreshInput,
  type PreviewResizeInput,
  type PreviewScreenshotArtifact,
  type PreviewTabActionInput,
  type PreviewTabId,
  type ThreadId,
  type PreviewViewportSetting,
  type PreviewZoomInput,
} from "@t3tools/contracts";
import {
  extractChromiumNetError,
  sanitizePreviewNavigationFailureDescription,
} from "@t3tools/shared/preview";
import type { BrowserContext, CDPSession, Page } from "playwright";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as Metrics from "../observability/Metrics.ts";
import * as BrowserExecutableResolver from "./BrowserExecutableResolver.ts";
import { gpuArgs } from "./PreviewBrowserHost.ts";
import * as DomRecorder from "./DomRecorder.ts";
import { PreviewRecordingPolicy } from "./PreviewRecordingPolicy.ts";
import * as PreviewManager from "./Manager.ts";
import * as VideoFrameSink from "./VideoFrameSink.ts";

interface ServerBrowserTab {
  readonly threadId: ThreadId;
  readonly tabId: string;
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly frames: PubSub.PubSub<PreviewFrameEvent>;
  sequence: number;
  zoomFactor: number;
  lastFrameAt: number;
  lastRequestedUrl: string | null;
  viewportSetting: PreviewViewportSetting;
  renderedViewport: { readonly width: number; readonly height: number };
  readonly screencastLeases: Set<symbol>;
  screencastStarted: boolean;
  screencastTransition: Promise<void>;
  disposalPromise: Promise<void> | null;
}

interface ServerBrowserRuntime {
  readonly context: BrowserContext;
  readonly source: BrowserExecutableResolver.BrowserExecutableResolution["source"];
}

export interface ServerBrowserManagerAdapter {
  readonly launchPersistentContext: (
    userDataDir: string,
    options: Parameters<(typeof import("playwright"))["chromium"]["launchPersistentContext"]>[1],
  ) => Promise<BrowserContext>;
  readonly spawn: typeof NodeChildProcess.spawn;
}

type BrowserDataKind = "cookies" | "cache" | "all";
type ServerBrowserTabDisposalReason =
  | "explicit-close"
  | "page-crash"
  | "page-close"
  | "context-closed"
  | "initialization-failed"
  | "shutdown";

interface ActiveRecordingCommon {
  readonly tabId: string;
  readonly threadId: ThreadId;
  readonly id: string;
  readonly outputPath: string;
  readonly startedAt: string;
  readonly mimeType: string;
  stopping: boolean;
  /** Watchdog that aborts a recording nobody stopped. Cleared by every stop path. */
  maxDurationTimer: ReturnType<typeof setTimeout> | null;
}

/** A screencast piped into a realtime encoder. Full fidelity, one child process. */
interface ActiveVideoRecording extends ActiveRecordingCommon {
  readonly kind: "video";
  readonly sink: VideoFrameSink.VideoFrameSink;
  readonly process: NodeChildProcess.ChildProcess;
  readonly exited: Promise<number | null>;
  readonly stderrChunks: string[];
  readonly screencastLease: symbol;
}

/** An rrweb event log written straight from the page. No encoder, no screencast. */
interface ActiveDomRecording extends ActiveRecordingCommon {
  readonly kind: "dom";
  readonly handle: DomRecorder.DomRecordingHandle;
}

type ActiveServerRecording = ActiveVideoRecording | ActiveDomRecording;

const RECORDING_VIDEO_MIME_TYPE = "video/webm";
const RECORDING_DOM_MIME_TYPE = "application/x-rrweb+jsonl";

const DEFAULT_VIEWPORT = { width: 1280, height: 800 } as const;
const MAX_VISIBLE_TEXT_LENGTH = 20_000;
const MAX_INTERACTIVE_ELEMENTS = 80;
const MAX_EVALUATION_BYTES = 2 * 1024 * 1024;
const RECORDING_FPS = 12;
const RECORDING_FINAL_FRAME_HOLD_MS = 2_000;
const RECORDING_DESKTOP_WIDTH = 1280;
const RECORDING_DESKTOP_HEIGHT = 720;
const RECORDING_FFMPEG_EXIT_TIMEOUT_MS = 10_000;
/**
 * A realtime vp8 encoder costs a core or three for as long as it runs, so no
 * recording may outlive its reviewer without bound. Any path that ends a review
 * without stopping its recording is capped here rather than left to run forever.
 */
const RECORDING_MAX_DURATION_MS = 30 * 60_000;
const BROWSER_CACHE_CLEAR_TIMEOUT_MS = 3_000;
const BROWSER_CONTEXT_CLOSE_TIMEOUT_MS = 5_000;
const PAGE_NAVIGATION_TIMEOUT_MS = 60_000;
const PAGE_NAVIGATION_GUARD_TIMEOUT_MS = PAGE_NAVIGATION_TIMEOUT_MS + 5_000;
const PAGE_CRASHED_FAILURE = {
  code: -1,
  description: "ERR_PAGE_CRASHED",
} as const;

type NavigationStatusReport =
  | "Loading"
  | "Success"
  | {
      readonly _tag: "Loading";
      readonly url: string;
    }
  | {
      readonly _tag: "LoadFailed";
      readonly url?: string;
      readonly cause?: unknown;
      readonly code?: number;
      readonly description?: string;
    };

/**
 * Mirrors the desktop host's recording-stop contract: the tag must survive
 * `serializeHostError` so `preview_recording_stop` callers can distinguish
 * "nothing was recording" from transport failures.
 */
export class PreviewRecordingNotActiveError extends Schema.TaggedError<PreviewRecordingNotActiveError>()(
  "PreviewAutomationRecordingNotActiveError",
  {
    tabId: Schema.NullOr(Schema.String),
  },
) {
  override get message(): string {
    return `No active browser recording was found for tab ${this.tabId ?? "unassigned"}.`;
  }
}

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const environmentHash = (environmentId: string): string =>
  NodeCrypto.createHash("sha256").update(environmentId).digest("hex").slice(0, 16);

const sanitizeArtifactSegment = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//u, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48) || "page";

const browserError = (cause: unknown): PreviewBrowserUnavailableError =>
  new PreviewBrowserUnavailableError({
    message: cause instanceof Error ? cause.message : String(cause),
  });

const navigationFailure = (
  cause: unknown,
): { readonly code: number; readonly description: string } =>
  extractChromiumNetError(cause) ?? {
    code: -1,
    description: sanitizePreviewNavigationFailureDescription(cause),
  };

const viewportFromResizeInput = (
  input: Pick<PreviewResizeInput, "viewport" | "renderedViewport">,
): { readonly width: number; readonly height: number } => {
  if (input.viewport._tag !== "fill") {
    return { width: input.viewport.width, height: input.viewport.height };
  }
  return input.renderedViewport ?? DEFAULT_VIEWPORT;
};

const withTimeoutFallback = async <A>(
  promise: Promise<A>,
  timeoutMs: number,
  fallback: A,
): Promise<A> => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<A>((resolve) => {
        timeout = setTimeout(() => resolve(fallback), timeoutMs);
        timeout.unref?.();
      }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
};

const withTimeoutReject = async <A>(
  promise: Promise<A>,
  timeoutMs: number,
  message: string,
): Promise<A> => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<A>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
        timeout.unref?.();
      }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
};

const modifiersDown = (modifiers: ReadonlyArray<string> | undefined, modifier: string): boolean =>
  modifiers?.includes(modifier) ?? false;

const playwrightModifiers = (modifiers: ReadonlyArray<string> | undefined): string[] => {
  const keys: string[] = [];
  if (modifiersDown(modifiers, "Alt")) keys.push("Alt");
  if (modifiersDown(modifiers, "Control")) keys.push("Control");
  if (modifiersDown(modifiers, "Meta")) keys.push("Meta");
  if (modifiersDown(modifiers, "Shift")) keys.push("Shift");
  return keys;
};

const readHistoryState = async (
  cdp: CDPSession,
): Promise<{ readonly canGoBack: boolean; readonly canGoForward: boolean }> => {
  try {
    const history = (await withTimeoutFallback(cdp.send("Page.getNavigationHistory"), 2_000, {
      currentIndex: 0,
      entries: [],
    })) as {
      readonly currentIndex?: number;
      readonly entries?: ReadonlyArray<unknown>;
    };
    const currentIndex = history.currentIndex ?? 0;
    const length = history.entries?.length ?? 0;
    return {
      canGoBack: currentIndex > 0,
      canGoForward: length > 0 && currentIndex < length - 1,
    };
  } catch {
    return { canGoBack: false, canGoForward: false };
  }
};

const selectorForElementScript = `
  (element) => {
    if (element.id) return "#" + CSS.escape(element.id);
    for (const attribute of ["data-testid", "name"]) {
      const value = element.getAttribute(attribute);
      if (value) return element.tagName.toLowerCase() + "[" + attribute + "=" + JSON.stringify(value) + "]";
    }
    const buildParts = (current, parts = []) => {
      if (!current || current.nodeType !== Node.ELEMENT_NODE || parts.length >= 8) return parts;
      const parent = current.parentElement;
      const siblings = parent
        ? Array.from(parent.children).filter((child) => child.tagName === current.tagName)
        : [];
      const base = current.tagName.toLowerCase();
      const part = siblings.length > 1
        ? base + ":nth-of-type(" + (siblings.indexOf(current) + 1) + ")"
        : base;
      return buildParts(parent, [part, ...parts]);
    };
    return buildParts(element).join(" > ");
  }
`;

export class ServerBrowserManager extends Context.Service<
  ServerBrowserManager,
  {
    readonly isEnabled: Effect.Effect<boolean>;
    readonly ensureTab: (
      input: PreviewTabActionInput & {
        readonly viewport?: PreviewViewportSetting;
        readonly renderedViewport?: { readonly width: number; readonly height: number };
      },
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly navigate: (
      input: PreviewTabActionInput & { readonly url: string },
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly resize: (
      input: PreviewResizeInput,
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly refresh: (
      input: PreviewRefreshInput,
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly close: (
      input: PreviewCloseInput & { readonly reason?: ServerBrowserTabDisposalReason },
    ) => Effect.Effect<void>;
    readonly goBack: (
      input: PreviewTabActionInput,
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly goForward: (
      input: PreviewTabActionInput,
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly zoom: (input: PreviewZoomInput) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly input: (
      input: PreviewInputEvent,
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly captureScreenshot: (
      input: PreviewTabActionInput,
    ) => Effect.Effect<PreviewScreenshotArtifact, PreviewBrowserUnavailableError>;
    readonly pickElementAt: (
      input: PreviewPickElementInput,
    ) => Effect.Effect<string | null, PreviewBrowserUnavailableError>;
    readonly clearBrowserData: (
      data: BrowserDataKind,
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly frames: (
      input: PreviewTabActionInput,
    ) => Effect.Effect<Stream.Stream<PreviewFrameEvent>, PreviewBrowserUnavailableError>;
    readonly automationStatus: (input: PreviewTabActionInput) => Effect.Effect<
      {
        readonly available: boolean;
        readonly visible: boolean;
        readonly tabId: string | null;
        readonly url: string | null;
        readonly title: string | null;
        readonly loading: boolean;
        readonly viewportSetting?: PreviewViewportSetting;
        readonly viewport?: { readonly width: number; readonly height: number };
      },
      never
    >;
    readonly automationSnapshot: (
      input: PreviewTabActionInput,
    ) => Effect.Effect<unknown, PreviewBrowserUnavailableError>;
    readonly automationClick: (
      input: PreviewTabActionInput & {
        readonly selector?: string;
        readonly locator?: string;
        readonly x?: number;
        readonly y?: number;
        readonly timeoutMs?: number;
      },
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly automationType: (
      input: PreviewTabActionInput & {
        readonly selector?: string;
        readonly locator?: string;
        readonly text: string;
        readonly clear?: boolean;
        readonly timeoutMs?: number;
      },
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly automationPress: (
      input: PreviewTabActionInput & {
        readonly key: string;
        readonly modifiers?: ReadonlyArray<string>;
      },
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly automationScroll: (
      input: PreviewTabActionInput & {
        readonly deltaX?: number;
        readonly deltaY?: number;
        readonly selector?: string;
        readonly locator?: string;
      },
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly automationEvaluate: (
      input: PreviewTabActionInput & {
        readonly expression: string;
        readonly awaitPromise?: boolean;
        readonly returnByValue?: boolean;
      },
    ) => Effect.Effect<unknown, PreviewBrowserUnavailableError>;
    readonly automationWaitFor: (
      input: PreviewTabActionInput & {
        readonly selector?: string;
        readonly locator?: string;
        readonly text?: string;
        readonly urlIncludes?: string;
        readonly timeoutMs?: number;
      },
    ) => Effect.Effect<void, PreviewBrowserUnavailableError>;
    readonly recordingSupported: Effect.Effect<boolean>;
    readonly recordingStart: (
      input: PreviewTabActionInput,
    ) => Effect.Effect<PreviewAutomationRecordingStatus, PreviewBrowserUnavailableError>;
    readonly recordingStop: (input: {
      readonly threadId: ThreadId;
      readonly tabId: string | null;
    }) => Effect.Effect<
      PreviewAutomationRecordingArtifact,
      PreviewBrowserUnavailableError | PreviewRecordingNotActiveError
    >;
  }
>()("t3/preview/ServerBrowserManager") {}

const defaultAdapter: ServerBrowserManagerAdapter = {
  launchPersistentContext: async (userDataDir, options) => {
    const playwright = (await import("playwright")) as typeof import("playwright");
    return playwright.chromium.launchPersistentContext(userDataDir, options);
  },
  spawn: NodeChildProcess.spawn,
};

function* serverBrowserManagerMake(adapter: ServerBrowserManagerAdapter) {
  const env = yield* HostProcess.Environment;
  const config = yield* ServerConfig.ServerConfig;
  const previewManager = yield* PreviewManager.PreviewManager;
  const recordingPolicy = yield* PreviewRecordingPolicy;
  const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const environmentId = yield* serverEnvironment.getEnvironmentId;
  const userDataDir = path.join(config.stateDir, "preview-browser", environmentHash(environmentId));
  const artifactDir = path.join(config.stateDir, "preview-artifacts");
  const tabs = new Map<string, ServerBrowserTab>();
  let runtime: ServerBrowserRuntime | null = null;
  let runtimeTransition: Promise<void> = Promise.resolve();
  let closingRuntimePromise: Promise<void> | null = null;
  const closingContexts = new WeakSet<BrowserContext>();
  let idleShutdownTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingTabRequests = 0;
  let legacyCacheCleared = false;
  const activeRecordings = new Map<string, ActiveServerRecording>();

  const enabled = config.mode === "web" && config.previewBrowserMode !== "off";
  const context = yield* Effect.context<never>();
  const runFork = Effect.runForkWith(context);
  const runPromise = Effect.runPromiseWith(context);

  const runDetached = <A, E>(effect: Effect.Effect<A, E>) => {
    runFork(effect.pipe(Effect.ignore));
  };

  const updateResourceGauges = () =>
    runDetached(
      Effect.all(
        [
          Metric.update(Metrics.serverBrowserRuntimes, runtime === null ? 0 : 1),
          Metric.update(Metrics.serverBrowserTabs, tabs.size),
          Metric.update(
            Metrics.serverBrowserScreencasts,
            [...tabs.values()].filter((tab) => tab.screencastStarted).length,
          ),
        ],
        { discard: true },
      ),
    );

  const serializeRuntime = <A>(operation: () => Promise<A>): Promise<A> => {
    const next = runtimeTransition.then(operation, operation);
    runtimeTransition = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const cancelIdleShutdown = () => {
    if (idleShutdownTimer === null) return;
    clearTimeout(idleShutdownTimer);
    idleShutdownTimer = null;
    runDetached(Effect.logDebug("server preview browser idle shutdown canceled"));
  };

  const transitionScreencast = (tab: ServerBrowserTab, operation: () => Promise<void>) => {
    const next = tab.screencastTransition.then(operation, operation);
    tab.screencastTransition = next.catch(() => {});
    return next;
  };

  const acquireScreencastLease = (tab: ServerBrowserTab, lease: symbol): Promise<void> =>
    transitionScreencast(tab, async () => {
      if (tab.disposalPromise !== null || tab.screencastLeases.has(lease)) return;
      const shouldStart = tab.screencastLeases.size === 0;
      tab.screencastLeases.add(lease);
      if (!shouldStart || tab.screencastStarted) return;
      try {
        await withTimeoutReject(
          tab.cdp.send("Page.startScreencast", {
            format: "jpeg",
            quality: config.previewBrowserJpegQuality,
            maxWidth: config.previewBrowserMaxFrameWidth,
            maxHeight: config.previewBrowserMaxFrameHeight,
          }),
          2_000,
          "Timed out while starting the server preview screencast.",
        );
        tab.screencastStarted = true;
        updateResourceGauges();
        runDetached(Effect.logDebug("server preview screencast started"));
      } catch (error) {
        tab.screencastLeases.delete(lease);
        runDetached(
          Effect.logWarning("server preview screencast start failed", {
            cause: error instanceof Error ? error.message : String(error),
          }),
        );
        throw error;
      }
    });

  const releaseScreencastLease = (tab: ServerBrowserTab, lease: symbol): Promise<void> =>
    transitionScreencast(tab, async () => {
      if (!tab.screencastLeases.delete(lease) || tab.screencastLeases.size > 0) return;
      if (!tab.screencastStarted) return;
      try {
        await withTimeoutReject(
          tab.cdp.send("Page.stopScreencast"),
          2_000,
          "Timed out while stopping the server preview screencast.",
        );
      } catch (error) {
        runDetached(
          Effect.logWarning("server preview screencast stop failed", {
            cause: error instanceof Error ? error.message : String(error),
          }),
        );
      } finally {
        tab.screencastStarted = false;
        updateResourceGauges();
        runDetached(Effect.logDebug("server preview screencast stopped"));
      }
    });

  const armRecordingWatchdog = (recording: ActiveServerRecording) => {
    recording.maxDurationTimer = setTimeout(() => {
      recording.maxDurationTimer = null;
      if (activeRecordings.get(recording.tabId) !== recording || recording.stopping) return;
      runDetached(
        Effect.logWarning("server preview recording exceeded its maximum duration", {
          tabId: recording.tabId,
          threadId: recording.threadId,
        }),
      );
      void abortRecording(recording).catch(() => {});
    }, RECORDING_MAX_DURATION_MS);
    recording.maxDurationTimer.unref?.();
  };

  const clearRecordingWatchdog = (recording: ActiveServerRecording) => {
    if (recording.maxDurationTimer === null) return;
    clearTimeout(recording.maxDurationTimer);
    recording.maxDurationTimer = null;
  };

  const abortRecording = async (recording: ActiveServerRecording): Promise<void> => {
    clearRecordingWatchdog(recording);
    if (!recording.stopping) recording.stopping = true;
    if (activeRecordings.get(recording.tabId) === recording) {
      activeRecordings.delete(recording.tabId);
    }
    if (recording.kind === "dom") {
      await recording.handle.abort().catch(() => {});
      return;
    }
    try {
      recording.process.stdin?.end();
    } catch {
      // stdin already closed.
    }
    const exitCode = await withTimeoutFallback<number | null | "timeout">(
      recording.exited,
      RECORDING_FFMPEG_EXIT_TIMEOUT_MS,
      "timeout" as const,
    );
    if (exitCode === "timeout") {
      try {
        recording.process.kill("SIGKILL");
      } catch {
        // Process already exited.
      }
      await withTimeoutFallback(recording.exited, 1_000, null);
    }
    const tab = tabs.get(recording.tabId);
    if (tab) await releaseScreencastLease(tab, recording.screencastLease);
  };

  const clearCacheThroughTemporaryTarget = async (context: BrowserContext): Promise<void> => {
    let page: Page | null = null;
    let cdp: CDPSession | null = null;
    try {
      page = await withTimeoutReject(
        context.newPage(),
        BROWSER_CACHE_CLEAR_TIMEOUT_MS,
        "Timed out while opening the browser cache-clear target.",
      );
      cdp = await withTimeoutReject(
        context.newCDPSession(page),
        BROWSER_CACHE_CLEAR_TIMEOUT_MS,
        "Timed out while attaching the browser cache-clear target.",
      );
      await withTimeoutReject(
        cdp.send("Network.clearBrowserCache"),
        BROWSER_CACHE_CLEAR_TIMEOUT_MS,
        "Timed out while clearing the server preview browser cache.",
      );
    } finally {
      if (cdp) await withTimeoutFallback(cdp.detach(), 1_000, undefined).catch(() => {});
      if (page) await withTimeoutFallback(page.close(), 1_000, undefined).catch(() => {});
    }
  };

  const reportStatus = (tab: ServerBrowserTab, status?: NavigationStatusReport) =>
    Effect.tryPromise({
      try: async () => {
        const statusTag = typeof status === "string" ? status : status?._tag;
        const url = tab.page.url();
        const [title, history] = await Promise.all([
          withTimeoutFallback(tab.page.title(), 2_000, "").catch(() => ""),
          readHistoryState(tab.cdp),
        ]);
        if (typeof status !== "string" && status?._tag === "LoadFailed") {
          const failureStatus = status;
          const failure =
            failureStatus?.description !== undefined
              ? { code: failureStatus.code ?? -1, description: failureStatus.description }
              : failureStatus?.cause !== undefined
                ? navigationFailure(failureStatus.cause)
                : PAGE_CRASHED_FAILURE;
          return {
            navStatus: {
              _tag: "LoadFailed" as const,
              url: failureStatus?.url ?? tab.lastRequestedUrl ?? (url || "about:blank"),
              title,
              code: failure.code,
              description: failure.description,
            },
            ...history,
          };
        }
        const statusUrl =
          typeof status !== "string" && status?._tag === "Loading" ? status.url : url;
        const navTag: "Loading" | "Success" = statusTag === "Loading" ? "Loading" : "Success";
        return {
          navStatus: {
            _tag: navTag,
            url: statusUrl || "about:blank",
            title,
          },
          ...history,
        };
      },
      catch: browserError,
    }).pipe(
      Effect.flatMap((state) =>
        previewManager.reportStatus({
          threadId: tab.threadId,
          tabId: tab.tabId,
          navStatus: state.navStatus,
          canGoBack: state.canGoBack,
          canGoForward: state.canGoForward,
        }),
      ),
      Effect.ignore,
    );

  const launchRuntime = async (): Promise<ServerBrowserRuntime> => {
    if (!enabled) {
      throw new PreviewBrowserUnavailableError({
        message: "Server-hosted browser preview is disabled.",
      });
    }
    const resolution = await runPromise(BrowserExecutableResolver.resolveBrowserExecutable(config));
    await NodeFSP.mkdir(userDataDir, { recursive: true });
    const args: string[] = [
      ...gpuArgs(env),
      "--disable-dev-shm-usage",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
    ];
    if (config.previewBrowserSandbox === "off" || config.previewBrowserSandbox === "auto") {
      args.push("--no-sandbox");
    }
    const options = {
      executablePath: resolution.executablePath,
      headless: true,
      args,
      viewport: DEFAULT_VIEWPORT,
      ignoreHTTPSErrors: true,
    };
    const contextPromise = adapter.launchPersistentContext(userDataDir, options);
    let context: Awaited<typeof contextPromise>;
    try {
      context = await withTimeoutReject(
        contextPromise,
        10_000,
        "Timed out while launching the server preview browser.",
      );
    } catch (error) {
      void contextPromise.then((lateContext) => lateContext.close()).catch(() => {});
      throw error;
    }
    const launched: ServerBrowserRuntime = { context, source: resolution.source };
    context.once("close", () => {
      if (runtime !== launched) return;
      runtime = null;
      cancelIdleShutdown();
      updateResourceGauges();
      if (!closingContexts.has(context)) {
        runDetached(Effect.logWarning("server preview browser runtime closed unexpectedly"));
      }
      for (const tab of tabs.values()) {
        void disposeTab(tab, "context-closed");
      }
    });
    if (!legacyCacheCleared) {
      legacyCacheCleared = true;
      await clearCacheThroughTemporaryTarget(context).catch((error) => {
        runDetached(
          Effect.logWarning("server preview legacy cache clear failed", {
            cause: error instanceof Error ? error.message : String(error),
          }),
        );
      });
    }
    for (const initialPage of context.pages()) {
      await withTimeoutFallback(initialPage.close(), 1_000, undefined).catch(() => {});
    }
    runDetached(
      Effect.logInfo("server preview browser runtime launched", { source: resolution.source }),
    );
    return launched;
  };

  const acquireRuntime = () =>
    serializeRuntime(async () => {
      if (closingRuntimePromise !== null) {
        await withTimeoutReject(
          closingRuntimePromise,
          BROWSER_CONTEXT_CLOSE_TIMEOUT_MS,
          "Timed out while waiting for the previous server preview browser to exit.",
        );
      }
      if (runtime !== null) return runtime;
      const launched = await launchRuntime();
      runtime = launched;
      updateResourceGauges();
      return launched;
    });

  const ensureRuntime = Effect.tryPromise({
    try: acquireRuntime,
    catch: browserError,
  });

  const scheduleIdleShutdown = () => {
    if (idleShutdownTimer !== null || runtime === null || tabs.size > 0 || pendingTabRequests > 0) {
      return;
    }
    idleShutdownTimer = setTimeout(() => {
      idleShutdownTimer = null;
      void shutdownRuntime("idle");
    }, config.previewBrowserIdleTtlMs);
    idleShutdownTimer.unref?.();
    runDetached(
      Effect.logDebug("server preview browser idle shutdown scheduled", {
        idleTtlMs: config.previewBrowserIdleTtlMs,
      }),
    );
  };

  const disposeTab = (
    tab: ServerBrowserTab,
    reason: ServerBrowserTabDisposalReason,
  ): Promise<void> => {
    if (tab.disposalPromise !== null) return tab.disposalPromise;
    tab.disposalPromise = (async () => {
      if (tabs.get(tab.tabId) === tab) tabs.delete(tab.tabId);
      updateResourceGauges();
      const recording = activeRecordings.get(tab.tabId);
      if (recording) await abortRecording(recording);
      await tab.screencastTransition.catch(() => {});
      tab.screencastLeases.clear();
      if (tab.screencastStarted) {
        try {
          await withTimeoutReject(
            tab.cdp.send("Page.stopScreencast"),
            2_000,
            "Timed out while stopping a disposed server preview screencast.",
          );
        } catch (error) {
          runDetached(
            Effect.logWarning("server preview screencast cleanup failed", {
              reason,
              cause: error instanceof Error ? error.message : String(error),
            }),
          );
        } finally {
          tab.screencastStarted = false;
          updateResourceGauges();
        }
      }
      await withTimeoutFallback(tab.cdp.detach(), 1_000, undefined).catch(() => {});
      if (!tab.page.isClosed()) {
        await withTimeoutFallback(
          tab.page.close({ runBeforeUnload: false }),
          2_000,
          undefined,
        ).catch(() => {});
      }
      await runPromise(PubSub.shutdown(tab.frames)).catch(() => {});
      runDetached(
        Effect.logInfo("server preview tab disposed", {
          reason,
          remainingTabCount: tabs.size,
        }),
      );
      scheduleIdleShutdown();
    })();
    return tab.disposalPromise;
  };

  const shutdownRuntime = (reason: "idle" | "service-shutdown"): Promise<void> =>
    serializeRuntime(async () => {
      if (reason === "idle" && (tabs.size > 0 || pendingTabRequests > 0)) return;
      const target = runtime;
      if (target === null) return;
      cancelIdleShutdown();
      for (const tab of tabs.values()) await disposeTab(tab, "shutdown");
      try {
        await clearCacheThroughTemporaryTarget(target.context);
      } catch (error) {
        runDetached(
          Effect.logWarning("server preview browser cache clear failed", {
            reason,
            cause: error instanceof Error ? error.message : String(error),
          }),
        );
      }
      closingContexts.add(target.context);
      const closePromise = target.context.close().then(() => undefined);
      const trackedClosePromise = closePromise
        .catch((error) => {
          runDetached(
            Effect.logWarning("server preview browser context shutdown failed", {
              reason,
              cause: error instanceof Error ? error.message : String(error),
            }),
          );
        })
        .finally(() => {
          if (closingRuntimePromise === trackedClosePromise) closingRuntimePromise = null;
        });
      closingRuntimePromise = trackedClosePromise;
      const closed = await withTimeoutFallback(
        trackedClosePromise.then(() => true),
        BROWSER_CONTEXT_CLOSE_TIMEOUT_MS,
        false,
      );
      if (closed === false) {
        runDetached(
          Effect.logWarning("server preview browser context shutdown timed out", { reason }),
        );
        return;
      }
      if (runtime === target) runtime = null;
      closingRuntimePromise = null;
      updateResourceGauges();
      runDetached(Effect.logInfo("server preview browser runtime shut down", { reason }));
    });

  const attachPageCore = Effect.fn("ServerBrowserManager.attachPageCore")(function* (
    input: PreviewTabActionInput & {
      readonly viewport?: PreviewViewportSetting;
      readonly renderedViewport?: { readonly width: number; readonly height: number };
    },
  ) {
    const existing = tabs.get(input.tabId);
    if (existing) return existing;
    const runtime = yield* ensureRuntime;
    const viewportSetting = input.viewport ?? FILL_PREVIEW_VIEWPORT;
    const renderedViewport =
      viewportSetting._tag === "fill"
        ? (input.renderedViewport ?? DEFAULT_VIEWPORT)
        : { width: viewportSetting.width, height: viewportSetting.height };
    const framePubSub = yield* PubSub.sliding<PreviewFrameEvent>(1);
    const page = yield* Effect.tryPromise({
      try: async () => {
        const pagePromise = runtime.context.newPage();
        let created: Page | null = null;
        try {
          created = await withTimeoutReject(
            pagePromise,
            3_000,
            "Timed out while creating the server preview browser page.",
          );
          await withTimeoutReject(
            created.setViewportSize(renderedViewport),
            2_000,
            "Timed out while sizing the server preview browser page.",
          );
          return created;
        } catch (error) {
          if (created) {
            void created.close().catch(() => {});
          } else {
            void pagePromise.then((latePage) => latePage.close()).catch(() => {});
          }
          throw error;
        }
      },
      catch: browserError,
    });
    const cdp = yield* Effect.tryPromise({
      try: async () => {
        const sessionPromise = runtime.context.newCDPSession(page);
        try {
          return await withTimeoutReject(
            sessionPromise,
            3_000,
            "Timed out while attaching browser automation to the server preview page.",
          );
        } catch (error) {
          void sessionPromise.then((lateSession) => lateSession.detach()).catch(() => {});
          void page.close().catch(() => {});
          throw error;
        }
      },
      catch: browserError,
    });
    const tab: ServerBrowserTab = {
      threadId: input.threadId,
      tabId: input.tabId,
      page,
      cdp,
      frames: framePubSub,
      sequence: 0,
      zoomFactor: 1,
      lastFrameAt: 0,
      lastRequestedUrl: null,
      viewportSetting,
      renderedViewport,
      screencastLeases: new Set(),
      screencastStarted: false,
      screencastTransition: Promise.resolve(),
      disposalPromise: null,
    };
    tabs.set(input.tabId, tab);
    updateResourceGauges();

    page.on("load", () => runDetached(reportStatus(tab, "Success")));
    page.on("crash", () => {
      runDetached(reportStatus(tab, { _tag: "LoadFailed" }));
      void disposeTab(tab, "page-crash");
    });
    page.on("close", () => {
      void disposeTab(tab, "page-close");
    });
    cdp.on("Page.screencastFrame", (event: unknown) => {
      const frame = event as {
        readonly data?: string;
        readonly sessionId?: number;
        readonly metadata?: { readonly deviceWidth?: number; readonly deviceHeight?: number };
      };
      if (typeof frame.sessionId === "number") {
        void cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
      }
      if (typeof frame.data !== "string") return;
      const now = Date.now();
      const recording = activeRecordings.get(tab.tabId);
      if (recording && recording.kind === "video" && !recording.stopping) {
        try {
          recording.sink.pushFrame(Buffer.from(frame.data, "base64"), now);
        } catch {
          // ffmpeg stdin is gone; the stop path surfaces the failure.
        }
      }
      const minInterval = 1000 / config.previewBrowserMaxFps;
      if (now - tab.lastFrameAt < minInterval) return;
      tab.lastFrameAt = now;
      tab.sequence += 1;
      const createdAt = new Date(now).toISOString();
      const previewFrame: PreviewFrameEvent = {
        threadId: tab.threadId,
        tabId: tab.tabId,
        sequence: tab.sequence,
        mimeType: "image/jpeg",
        data: frame.data,
        width: Math.max(1, Math.round(frame.metadata?.deviceWidth ?? tab.renderedViewport.width)),
        height: Math.max(
          1,
          Math.round(frame.metadata?.deviceHeight ?? tab.renderedViewport.height),
        ),
        createdAt,
      };
      runDetached(PubSub.publish(framePubSub, previewFrame));
    });
    yield* Effect.tryPromise({
      try: () => withTimeoutReject(cdp.send("Page.enable"), 2_000, "Timed out enabling CDP Page."),
      catch: browserError,
    }).pipe(Effect.tapError(() => Effect.promise(() => disposeTab(tab, "initialization-failed"))));
    return tab;
  });

  const attachPage = Effect.fn("ServerBrowserManager.attachPage")(function* (
    input: PreviewTabActionInput & {
      readonly viewport?: PreviewViewportSetting;
      readonly renderedViewport?: { readonly width: number; readonly height: number };
    },
  ) {
    const existing = tabs.get(input.tabId);
    if (existing && existing.disposalPromise === null && !existing.page.isClosed()) return existing;
    if (existing) yield* Effect.promise(() => disposeTab(existing, "page-close"));
    cancelIdleShutdown();
    pendingTabRequests += 1;
    return yield* attachPageCore(input).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          pendingTabRequests -= 1;
          scheduleIdleShutdown();
        }),
      ),
    );
  });

  const getTab = Effect.fn("ServerBrowserManager.getTab")(function* (input: PreviewTabActionInput) {
    return yield* attachPage(input);
  });

  const ensureTab: ServerBrowserManager["Service"]["ensureTab"] = (input) =>
    attachPage(input).pipe(
      Effect.timeoutOrElse({
        duration: "10 seconds",
        orElse: () =>
          Effect.fail(
            new PreviewBrowserUnavailableError({
              message: "Timed out while initializing the server preview browser tab.",
            }),
          ),
      }),
      Effect.asVoid,
    );

  const navigate: ServerBrowserManager["Service"]["navigate"] = Effect.fn(
    "ServerBrowserManager.navigate",
  )(function* (input) {
    const tab = yield* getTab(input);
    tab.lastRequestedUrl = input.url;
    yield* reportStatus(tab, { _tag: "Loading", url: input.url });
    yield* Effect.tryPromise({
      try: () =>
        withTimeoutReject(
          tab.page.goto(input.url, {
            waitUntil: "domcontentloaded",
            timeout: PAGE_NAVIGATION_TIMEOUT_MS,
          }),
          PAGE_NAVIGATION_GUARD_TIMEOUT_MS,
          "Timed out while navigating the server preview browser page.",
        ),
      catch: browserError,
    }).pipe(
      Effect.tapError((error) =>
        reportStatus(tab, { _tag: "LoadFailed", url: input.url, cause: error }),
      ),
    );
    yield* reportStatus(tab, "Success");
  });

  const resize: ServerBrowserManager["Service"]["resize"] = Effect.fn(
    "ServerBrowserManager.resize",
  )(function* (input) {
    const tab = yield* getTab(input);
    const renderedViewport = viewportFromResizeInput(input);
    tab.viewportSetting = input.viewport;
    tab.renderedViewport = renderedViewport;
    yield* Effect.tryPromise({
      try: async () => {
        await tab.page.setViewportSize(renderedViewport);
      },
      catch: browserError,
    });
  });

  const refresh: ServerBrowserManager["Service"]["refresh"] = Effect.fn(
    "ServerBrowserManager.refresh",
  )(function* (input) {
    const tab = yield* getTab(input);
    yield* reportStatus(tab, "Loading");
    yield* Effect.tryPromise({
      try: () =>
        input.bypassCache
          ? tab.cdp.send("Page.reload", { ignoreCache: true })
          : tab.page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 }),
      catch: browserError,
    });
  });

  const close: ServerBrowserManager["Service"]["close"] = Effect.fn("ServerBrowserManager.close")(
    function* (input) {
      const targets = input.tabId
        ? [tabs.get(input.tabId)].filter((tab): tab is ServerBrowserTab => tab !== undefined)
        : Array.from(tabs.values()).filter((tab) => tab.threadId === input.threadId);
      yield* Effect.forEach(
        targets,
        (tab) => Effect.promise(() => disposeTab(tab, input.reason ?? "explicit-close")),
        { discard: true },
      );
    },
  );

  const goBack: ServerBrowserManager["Service"]["goBack"] = Effect.fn(
    "ServerBrowserManager.goBack",
  )(function* (input) {
    const tab = yield* getTab(input);
    yield* Effect.tryPromise({
      try: () => tab.page.goBack({ waitUntil: "domcontentloaded", timeout: 30_000 }),
      catch: browserError,
    }).pipe(Effect.asVoid);
  });

  const goForward: ServerBrowserManager["Service"]["goForward"] = Effect.fn(
    "ServerBrowserManager.goForward",
  )(function* (input) {
    const tab = yield* getTab(input);
    yield* Effect.tryPromise({
      try: () => tab.page.goForward({ waitUntil: "domcontentloaded", timeout: 30_000 }),
      catch: browserError,
    }).pipe(Effect.asVoid);
  });

  const zoom: ServerBrowserManager["Service"]["zoom"] = Effect.fn("ServerBrowserManager.zoom")(
    function* (input) {
      const tab = yield* getTab(input);
      const next =
        input.action === "reset"
          ? 1
          : Math.max(0.25, Math.min(3, tab.zoomFactor + (input.action === "in" ? 0.1 : -0.1)));
      tab.zoomFactor = next;
      yield* Effect.tryPromise({
        try: () =>
          tab.page.evaluate((factor) => {
            (globalThis as any).document.documentElement.style.zoom = String(factor);
          }, next),
        catch: browserError,
      });
    },
  );

  const input: ServerBrowserManager["Service"]["input"] = Effect.fn("ServerBrowserManager.input")(
    function* (event) {
      const tab = yield* getTab(event);
      yield* Effect.tryPromise({
        try: async () => {
          switch (event.type) {
            case "pointerMove":
              await tab.page.mouse.move(event.x, event.y);
              break;
            case "pointerDown":
              await tab.page.mouse.move(event.x, event.y);
              await tab.page.mouse.down({ button: event.button === 2 ? "right" : "left" });
              break;
            case "pointerUp":
              await tab.page.mouse.move(event.x, event.y);
              await tab.page.mouse.up({ button: event.button === 2 ? "right" : "left" });
              break;
            case "wheel":
              await tab.page.mouse.move(event.x, event.y);
              await tab.page.mouse.wheel(event.deltaX, event.deltaY);
              break;
            case "keyDown":
              if (event.text && event.text.length === 1 && event.key.length === 1) {
                await tab.page.keyboard.insertText(event.text);
              } else {
                await tab.page.keyboard.down(event.key);
              }
              break;
            case "keyUp":
              await tab.page.keyboard.up(event.key);
              break;
          }
        },
        catch: browserError,
      });
    },
  );

  const captureScreenshot: ServerBrowserManager["Service"]["captureScreenshot"] = Effect.fn(
    "ServerBrowserManager.captureScreenshot",
  )(function* (input) {
    const tab = yield* getTab(input);
    const [createdAt, millis] = yield* Effect.all([nowIso, Clock.currentTimeMillis]);
    const id = `browser-screenshot-${sanitizeArtifactSegment(tab.page.url())}-${millis.toString(36)}`;
    const artifactPath = path.join(artifactDir, `${id}.png`);
    const data = yield* Effect.tryPromise({
      try: () => tab.page.screenshot({ type: "png", fullPage: false }),
      catch: browserError,
    });
    yield* fileSystem
      .makeDirectory(artifactDir, { recursive: true })
      .pipe(Effect.mapError(browserError));
    yield* fileSystem.writeFile(artifactPath, data).pipe(Effect.mapError(browserError));
    return {
      id,
      threadId: input.threadId,
      tabId: input.tabId,
      path: artifactPath,
      mimeType: "image/png" as const,
      sizeBytes: data.byteLength,
      createdAt,
    };
  });

  const pickElementAt: ServerBrowserManager["Service"]["pickElementAt"] = Effect.fn(
    "ServerBrowserManager.pickElementAt",
  )(function* (input) {
    const tab = yield* getTab(input);
    return yield* Effect.tryPromise({
      try: () =>
        tab.page.evaluate(
          ({ x, y, selectorSource }) => {
            const document = (globalThis as any).document;
            const element = document.elementFromPoint(x, y);
            if (!element) return null;
            const selectorFor = (0, eval)(selectorSource) as (element: any) => string;
            const rect = element.getBoundingClientRect();
            const label =
              element.getAttribute("aria-label") ||
              element.innerText ||
              element.getAttribute("name") ||
              element.tagName.toLowerCase();
            return `${element.tagName.toLowerCase()} ${JSON.stringify(label.slice(0, 120))} at ${selectorFor(element)} (${Math.round(rect.x)}, ${Math.round(rect.y)}, ${Math.round(rect.width)}x${Math.round(rect.height)})`;
          },
          { x: input.x, y: input.y, selectorSource: selectorForElementScript },
        ),
      catch: browserError,
    });
  });

  const clearBrowserData: ServerBrowserManager["Service"]["clearBrowserData"] = Effect.fn(
    "ServerBrowserManager.clearBrowserData",
  )(function* (data) {
    const runtime = yield* ensureRuntime;
    if (data === "cookies" || data === "all") {
      yield* Effect.tryPromise({
        try: () => runtime.context.clearCookies(),
        catch: browserError,
      });
    }
    if (data === "cache" || data === "all") {
      yield* Effect.tryPromise({
        try: () => clearCacheThroughTemporaryTarget(runtime.context),
        catch: browserError,
      });
    }
  });

  const frames: ServerBrowserManager["Service"]["frames"] = Effect.fn(
    "ServerBrowserManager.frames",
  )(function* (input) {
    const tab = yield* getTab(input);
    return Stream.unwrap(
      Effect.gen(function* () {
        const lease = Symbol("frame-subscriber");
        yield* Effect.promise(() =>
          acquireScreencastLease(tab, lease).catch((error) => {
            runDetached(
              Effect.logWarning("server preview frame subscription failed to start screencast", {
                cause: error instanceof Error ? error.message : String(error),
              }),
            );
          }),
        );
        return Stream.fromPubSub(tab.frames).pipe(
          Stream.ensuring(
            Effect.promise(() => releaseScreencastLease(tab, lease)).pipe(Effect.ignore),
          ),
        );
      }),
    );
  });

  const automationStatus: ServerBrowserManager["Service"]["automationStatus"] = Effect.fn(
    "ServerBrowserManager.automationStatus",
  )(function* (input) {
    const tab = tabs.get(input.tabId);
    if (!tab || tab.page.isClosed()) {
      return {
        available: enabled,
        visible: true,
        tabId: tab?.tabId ?? null,
        url: null,
        title: null,
        loading: false,
      };
    }
    const title = yield* Effect.promise(() => tab.page.title().catch(() => ""));
    return {
      available: true,
      visible: true,
      tabId: input.tabId,
      url: tab.page.url() || null,
      title,
      loading: false,
      viewportSetting: tab.viewportSetting,
      viewport: tab.renderedViewport,
    };
  });

  const automationSnapshot: ServerBrowserManager["Service"]["automationSnapshot"] = Effect.fn(
    "ServerBrowserManager.automationSnapshot",
  )(function* (input) {
    const tab = yield* getTab(input);
    const pageInfo = yield* Effect.tryPromise({
      try: () =>
        tab.page.evaluate(
          ({ maxText, maxElements, selectorSource }) => {
            const document = (globalThis as any).document;
            const location = (globalThis as any).location;
            const getComputedStyle = (globalThis as any).getComputedStyle;
            const selectorFor = (0, eval)(selectorSource) as (element: any) => string;
            const visible = (element: any) => {
              const style = getComputedStyle(element);
              const rect = element.getBoundingClientRect();
              return (
                style.visibility !== "hidden" &&
                style.display !== "none" &&
                rect.width > 0 &&
                rect.height > 0
              );
            };
            const elements = Array.from<any>(
              document.querySelectorAll("a[href],button,input,textarea,select,[role],[tabindex]"),
            )
              .filter(visible)
              .slice(0, maxElements)
              .map((element) => {
                const rect = element.getBoundingClientRect();
                return {
                  tag: element.tagName.toLowerCase(),
                  role: element.getAttribute("role"),
                  name:
                    element.getAttribute("aria-label") ||
                    element.innerText ||
                    element.getAttribute("name") ||
                    "",
                  selector: selectorFor(element),
                  x: rect.x,
                  y: rect.y,
                  width: rect.width,
                  height: rect.height,
                };
              });
            return {
              url: location.href,
              title: document.title,
              loading: document.readyState !== "complete",
              visibleText: (document.body?.innerText || "").slice(0, maxText),
              interactiveElements: elements,
            };
          },
          {
            maxText: MAX_VISIBLE_TEXT_LENGTH,
            maxElements: MAX_INTERACTIVE_ELEMENTS,
            selectorSource: selectorForElementScript,
          },
        ),
      catch: browserError,
    });
    const [accessibilityTree, screenshot] = yield* Effect.all([
      Effect.promise(() => tab.cdp.send("Accessibility.getFullAXTree").catch(() => null)),
      Effect.tryPromise({
        try: () => tab.page.screenshot({ type: "png", fullPage: false }),
        catch: browserError,
      }),
    ]);
    return {
      ...pageInfo,
      accessibilityTree,
      consoleEntries: [],
      networkEntries: [],
      actionTimeline: [],
      screenshot: {
        mimeType: "image/png" as const,
        data: screenshot.toString("base64"),
        width: tab.renderedViewport.width,
        height: tab.renderedViewport.height,
      },
    };
  });

  const resolveLocator = (page: Page, input: { selector?: string; locator?: string }) =>
    input.locator
      ? page.locator(input.locator)
      : input.selector
        ? page.locator(input.selector)
        : null;

  const automationClick: ServerBrowserManager["Service"]["automationClick"] = Effect.fn(
    "ServerBrowserManager.automationClick",
  )(function* (input) {
    const tab = yield* getTab(input);
    yield* Effect.tryPromise({
      try: async () => {
        const locator = resolveLocator(tab.page, input);
        if (locator) await locator.click({ timeout: input.timeoutMs ?? 15_000 });
        else await tab.page.mouse.click(input.x ?? 0, input.y ?? 0);
      },
      catch: browserError,
    });
  });

  const automationType: ServerBrowserManager["Service"]["automationType"] = Effect.fn(
    "ServerBrowserManager.automationType",
  )(function* (input) {
    const tab = yield* getTab(input);
    yield* Effect.tryPromise({
      try: async () => {
        const locator = resolveLocator(tab.page, input);
        if (locator) {
          if (input.clear) await locator.fill("", { timeout: input.timeoutMs ?? 15_000 });
          await locator.fill(input.text, { timeout: input.timeoutMs ?? 15_000 });
          return;
        }
        await tab.page.keyboard.insertText(input.text);
      },
      catch: browserError,
    });
  });

  const automationPress: ServerBrowserManager["Service"]["automationPress"] = Effect.fn(
    "ServerBrowserManager.automationPress",
  )(function* (input) {
    const tab = yield* getTab(input);
    yield* Effect.tryPromise({
      try: async () => {
        const modifiers = playwrightModifiers(input.modifiers);
        for (const modifier of modifiers) await tab.page.keyboard.down(modifier);
        try {
          await tab.page.keyboard.press(input.key);
        } finally {
          for (const modifier of modifiers.toReversed()) await tab.page.keyboard.up(modifier);
        }
      },
      catch: browserError,
    });
  });

  const automationScroll: ServerBrowserManager["Service"]["automationScroll"] = Effect.fn(
    "ServerBrowserManager.automationScroll",
  )(function* (input) {
    const tab = yield* getTab(input);
    yield* Effect.tryPromise({
      try: async () => {
        const locator = resolveLocator(tab.page, input);
        if (locator) {
          await locator.evaluate(
            (element, delta) =>
              (element as any).scrollBy({ left: delta.x, top: delta.y, behavior: "instant" }),
            { x: input.deltaX ?? 0, y: input.deltaY ?? 0 },
          );
          return;
        }
        await tab.page.mouse.wheel(input.deltaX ?? 0, input.deltaY ?? 0);
      },
      catch: browserError,
    });
  });

  const automationEvaluate: ServerBrowserManager["Service"]["automationEvaluate"] = Effect.fn(
    "ServerBrowserManager.automationEvaluate",
  )(function* (input) {
    const tab = yield* getTab(input);
    const value = yield* Effect.tryPromise({
      try: () => tab.page.evaluate(`(${input.expression})`),
      catch: browserError,
    });
    // oxlint-disable-next-line effecttsgo/global-json-in-effect -- page.evaluate already returned a serialized value.
    const bytes = Buffer.byteLength(JSON.stringify(value ?? null), "utf8");
    if (bytes > MAX_EVALUATION_BYTES) {
      return yield* new PreviewBrowserUnavailableError({
        message: `Preview automation evaluate result exceeded ${MAX_EVALUATION_BYTES} bytes.`,
      });
    }
    return value;
  });

  const automationWaitFor: ServerBrowserManager["Service"]["automationWaitFor"] = Effect.fn(
    "ServerBrowserManager.automationWaitFor",
  )(function* (input) {
    const tab = yield* getTab(input);
    const timeout = input.timeoutMs ?? 15_000;
    yield* Effect.tryPromise({
      try: async () => {
        if (input.selector || input.locator) {
          await resolveLocator(tab.page, input)?.waitFor({ timeout });
        }
        if (input.text) await tab.page.getByText(input.text).waitFor({ timeout });
        if (input.urlIncludes) {
          await tab.page.waitForURL((url) => url.toString().includes(input.urlIncludes!), {
            timeout,
          });
        }
      },
      catch: browserError,
    });
  });

  /**
   * Attach the rrweb recorder to a tab. Fails when the page refuses the injection,
   * which is the signal for `recordingStart` to fall back to the video encoder.
   */
  const startDomRecording = Effect.fn("ServerBrowserManager.startDomRecording")(function* (input: {
    readonly tab: ServerBrowserTab;
    readonly id: string;
    readonly startedAt: string;
  }) {
    const outputPath = path.join(artifactDir, `${input.id}.rrweb.jsonl`);
    return yield* Effect.tryPromise({
      try: async (): Promise<ActiveDomRecording> => {
        const recordScript = await DomRecorder.loadRrwebRecordScript();
        const file = await NodeFSP.open(outputPath, "a");
        let queue: Promise<unknown> = Promise.resolve();
        const sink: DomRecorder.DomRecordingSink = {
          // Serialize appends so batches cannot interleave inside a line.
          write: (line) => {
            queue = queue.then(() => file.write(line));
            return queue.then(() => undefined);
          },
          close: async () => {
            await queue.catch(() => {});
            await file.close().catch(() => {});
          },
        };
        const handle = await DomRecorder.startDomRecording({
          page: input.tab.page as unknown as DomRecorder.DomRecorderPage,
          sink,
          recordScript,
        });
        return {
          kind: "dom",
          tabId: input.tab.tabId,
          threadId: input.tab.threadId,
          id: input.id,
          outputPath,
          startedAt: input.startedAt,
          mimeType: RECORDING_DOM_MIME_TYPE,
          stopping: false,
          maxDurationTimer: null,
          handle,
        };
      },
      catch: browserError,
    });
  });

  const recordingSupported = Effect.suspend(() =>
    enabled ? BrowserExecutableResolver.resolveFfmpegAvailability(config) : Effect.succeed(false),
  );

  const recordingStart: ServerBrowserManager["Service"]["recordingStart"] = Effect.fn(
    "ServerBrowserManager.recordingStart",
  )(function* (input) {
    const existing = activeRecordings.get(input.tabId ?? "");
    if (existing && !existing.stopping) {
      return {
        tabId: existing.tabId as PreviewTabId,
        recording: true,
        startedAt: existing.startedAt,
      };
    }

    const tab = yield* getTab(input);
    yield* fileSystem
      .makeDirectory(artifactDir, { recursive: true })
      .pipe(Effect.mapError(browserError));
    const [startedAt, millis] = yield* Effect.all([nowIso, Clock.currentTimeMillis]);
    const safeTabId = tab.tabId.replace(/[^a-z0-9_-]/gi, "-").slice(-48);
    const id = `browser-recording-${millis.toString(36)}-${safeTabId}`;

    // rrweb first unless this project pinned the encoder: it needs no child process
    // and no screencast, so it is the cheaper recorder by a wide margin.
    const recordingMode = yield* recordingPolicy.modeForThread(tab.threadId);
    if (recordingMode !== "video") {
      const domRecording = yield* startDomRecording({ tab, id, startedAt }).pipe(Effect.option);
      if (Option.isSome(domRecording)) {
        activeRecordings.set(tab.tabId, domRecording.value);
        armRecordingWatchdog(domRecording.value);
        return { tabId: tab.tabId as PreviewTabId, recording: true, startedAt };
      }
      if (recordingMode === "dom") {
        return yield* browserError(new Error("The DOM recorder could not attach to the page."));
      }
      yield* Effect.logWarning("dom recording unavailable, falling back to the video encoder", {
        tabId: tab.tabId,
      });
    }

    const ffmpegPath = yield* BrowserExecutableResolver.resolveFfmpegExecutable(config).pipe(
      Effect.mapError(browserError),
    );
    const outputPath = path.join(artifactDir, `${id}.webm`);
    // Record to a stable 16:9 desktop canvas. Individual desktop and mobile
    // frames are scaled and letterboxed by ffmpeg, so viewport changes during
    // a review cannot invalidate the recording stream.
    const scale = Math.min(
      1,
      config.previewBrowserMaxFrameWidth / RECORDING_DESKTOP_WIDTH,
      config.previewBrowserMaxFrameHeight / RECORDING_DESKTOP_HEIGHT,
    );
    const args = VideoFrameSink.buildFfmpegArgs({
      width: RECORDING_DESKTOP_WIDTH * scale,
      height: RECORDING_DESKTOP_HEIGHT * scale,
      fps: RECORDING_FPS,
      outputPath,
    });

    const recording = yield* Effect.try({
      try: () => {
        const child = adapter.spawn(ffmpegPath, args, {
          stdio: ["pipe", "ignore", "pipe"],
        });
        child.stdin?.on("error", () => {});
        const stderrChunks: string[] = [];
        child.stderr?.setEncoding("utf8");
        child.stderr?.on("data", (chunk: string) => {
          stderrChunks.push(chunk);
          if (stderrChunks.length > 16) stderrChunks.shift();
        });
        const exited = new Promise<number | null>((resolve) => {
          child.once("exit", (code) => resolve(code));
          child.once("error", () => resolve(null));
        });
        const sink = VideoFrameSink.createVideoFrameSink({
          fps: RECORDING_FPS,
          maxFinalFrameHoldMs: RECORDING_FINAL_FRAME_HOLD_MS,
          write: (frame) => {
            child.stdin?.write(frame);
          },
        });
        const started: ActiveVideoRecording = {
          kind: "video",
          mimeType: RECORDING_VIDEO_MIME_TYPE,
          tabId: tab.tabId,
          threadId: tab.threadId,
          id,
          outputPath,
          startedAt,
          sink,
          process: child,
          exited,
          stderrChunks,
          screencastLease: Symbol("recording"),
          stopping: false,
          maxDurationTimer: null,
        };
        return started;
      },
      catch: browserError,
    });
    activeRecordings.set(recording.tabId, recording);
    armRecordingWatchdog(recording);
    void recording.exited.then(() => {
      if (activeRecordings.get(recording.tabId) !== recording || recording.stopping) return;
      runDetached(Effect.logWarning("server preview recording process exited unexpectedly"));
      void abortRecording(recording).catch(() => {});
    });
    yield* Effect.tryPromise({
      try: () => acquireScreencastLease(tab, recording.screencastLease),
      catch: browserError,
    }).pipe(Effect.tapError(() => Effect.promise(() => abortRecording(recording))));

    // Seed one frame so a static page still yields a non-empty video.
    yield* Effect.tryPromise({
      try: () => tab.page.screenshot({ type: "jpeg" }),
      catch: browserError,
    }).pipe(
      Effect.flatMap((seed) =>
        Clock.currentTimeMillis.pipe(
          Effect.map((seededAt) => {
            if (activeRecordings.get(recording.tabId) === recording && !recording.stopping) {
              recording.sink.pushFrame(seed, seededAt);
            }
          }),
        ),
      ),
      Effect.tapError(() => Effect.promise(() => abortRecording(recording))),
    );

    return { tabId: tab.tabId as PreviewTabId, recording: true, startedAt };
  });

  const recordingStop: ServerBrowserManager["Service"]["recordingStop"] = Effect.fn(
    "ServerBrowserManager.recordingStop",
  )(function* (input) {
    const recording =
      input.tabId !== null
        ? activeRecordings.get(input.tabId)
        : [...activeRecordings.values()].find(
            (candidate) => candidate.threadId === input.threadId && !candidate.stopping,
          );
    if (!recording || recording.stopping) {
      return yield* new PreviewRecordingNotActiveError({ tabId: input.tabId });
    }
    clearRecordingWatchdog(recording);
    recording.stopping = true;
    activeRecordings.delete(recording.tabId);
    const recordingTab = tabs.get(recording.tabId);

    const [createdAt, stoppedAtMillis] = yield* Effect.all([nowIso, Clock.currentTimeMillis]);

    if (recording.kind === "dom") {
      const sizeBytes = yield* Effect.tryPromise({
        try: async () => {
          await recording.handle.stop();
          if (recording.handle.eventCount() === 0) {
            throw new Error("The page reported no DOM events for this recording.");
          }
          const stats = await NodeFSP.stat(recording.outputPath);
          return stats.size;
        },
        catch: browserError,
      });
      return {
        id: recording.id,
        tabId: recording.tabId as PreviewTabId,
        path: recording.outputPath,
        mimeType: recording.mimeType,
        sizeBytes,
        createdAt,
      };
    }

    const sizeBytes = yield* Effect.tryPromise({
      try: async () => {
        recording.sink.flush(stoppedAtMillis);
        recording.process.stdin?.end();
        const exitCode = await Promise.race([
          recording.exited,
          new Promise<"timeout">((resolve) =>
            setTimeout(() => resolve("timeout"), RECORDING_FFMPEG_EXIT_TIMEOUT_MS),
          ),
        ]);
        if (exitCode === "timeout") {
          try {
            recording.process.kill("SIGKILL");
          } catch {
            // Process already exited.
          }
          throw new Error("ffmpeg did not finalize the recording in time.");
        }
        if (exitCode !== 0) {
          const stderr = recording.stderrChunks.join("").trim();
          throw new Error(
            `ffmpeg exited with code ${exitCode ?? "unknown"}${stderr ? `: ${stderr}` : ""}`,
          );
        }
        const stats = await NodeFSP.stat(recording.outputPath);
        return stats.size;
      },
      catch: browserError,
    }).pipe(
      Effect.ensuring(
        recordingTab
          ? Effect.promise(() =>
              releaseScreencastLease(recordingTab, recording.screencastLease),
            ).pipe(Effect.ignore)
          : Effect.void,
      ),
    );

    return {
      id: recording.id,
      tabId: recording.tabId as PreviewTabId,
      path: recording.outputPath,
      mimeType: recording.mimeType,
      sizeBytes,
      createdAt,
    };
  });

  yield* Effect.all(
    [
      Metric.update(Metrics.serverBrowserRuntimes, 0),
      Metric.update(Metrics.serverBrowserTabs, 0),
      Metric.update(Metrics.serverBrowserScreencasts, 0),
    ],
    { discard: true },
  );

  yield* Effect.addFinalizer(() =>
    Effect.tryPromise({
      try: async () => {
        cancelIdleShutdown();
        for (const tab of tabs.values()) await disposeTab(tab, "shutdown");
        for (const recording of activeRecordings.values()) await abortRecording(recording);
        await shutdownRuntime("service-shutdown");
      },
      catch: () => undefined,
    }).pipe(Effect.ignore),
  );

  return ServerBrowserManager.of({
    isEnabled: Effect.succeed(enabled),
    ensureTab,
    navigate,
    resize,
    refresh,
    close,
    goBack,
    goForward,
    zoom,
    input,
    captureScreenshot,
    pickElementAt,
    clearBrowserData,
    frames,
    automationStatus,
    automationSnapshot,
    automationClick,
    automationType,
    automationPress,
    automationScroll,
    automationEvaluate,
    automationWaitFor,
    recordingSupported,
    recordingStart,
    recordingStop,
  });
}

export const makeWithAdapter = Effect.fn("ServerBrowserManager.makeWithAdapter")(
  serverBrowserManagerMake,
);

const make = makeWithAdapter(defaultAdapter);

export const layer = Layer.effect(ServerBrowserManager, make);
