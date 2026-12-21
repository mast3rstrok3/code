import { msg, T, useGT } from "gt-react";
import {
  type AppStack,
  type AppStackBundlePlanMember,
  type AppStackGetPodLogsResult,
  type AppStackOmittedServices,
  type AppStackPod,
  type EnvironmentId,
  type ScopedThreadRef,
  type AppStackVariant,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  BoxesIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  CornerLeftUpIcon,
  FolderIcon,
  InfoIcon,
  KeyRoundIcon,
  LoaderIcon,
  PanelRightIcon,
  PlayIcon,
  PlusIcon,
  PowerIcon,
  RefreshCwIcon,
  Rows3Icon,
  RotateCcwIcon,
  ScrollTextIcon,
  ShieldCheckIcon,
  ShieldIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { OpenPreviewMutation } from "~/browser/openFileInPreview";
import { openUrlInPreview } from "~/browser/openFileInPreview";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import {
  ensureBrowseDirectoryPath,
  getBrowseParentPath,
} from "@t3tools/client-runtime/state/projects";
import { cn } from "~/lib/utils";
import { isPreviewSupportedInRuntime } from "~/previewStateStore";
import { appStackEnvironment } from "~/state/appStacks";
import { useServerConfigs } from "~/state/entities";
import { filesystemEnvironment } from "~/state/filesystem";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { AppStackBundleAppChecklist } from "./AppStackBundleAppChecklist";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Toggle, ToggleGroup } from "./ui/toggle-group";
import {
  APP_STACK_VARIANTS,
  appStackDisplayName,
  appStackVariantForComposePath,
  deriveAppStackNamespaceFromPath,
} from "@t3tools/shared/appStack";

import {
  APP_STACK_STATUS_FILTERS,
  appStackBulkDeleteConfirmation,
  appStackBulkDeleteFailureMessage,
  deleteAppStacks,
  appStackBundleApps,
  appStackBundleMemberDescription,
  appStackMatchesStatusFilter,
  appStackProtectionAction,
  appStackPlatformMembers,
  appStackRangeIds,
  appStackSelectionState,
  appStackStartShape,
  appStackStatusFilterCounts,
  autoCreateNotice,
  defaultAppStackBundleSelection,
  missingAppStackBundleMembers,
  isProtectedAppStack,
  isTransitioningAppStackStatus,
  orderAppStacksForPanel,
  primaryPreviewForStack,
  previewForPod,
  previewUrlForService,
  reconcileAppStackIds,
  shouldPollAppStacks,
  type AppStackStatusFilter,
  type AutoCreateNotice,
  type PreviewCandidate,
} from "@t3tools/client-runtime/app-stack-panel";
import {
  displayStackName,
  isSameOrChildStackPath,
  normalizeStackWorktreePath as normalizeWorktreePath,
  resolveCurrentStackPath,
} from "@t3tools/client-runtime/app-stack-logs";

const KUBERNETES_NAMESPACE_MAX_LENGTH = 63;

// The thread fields are null on the App Stacks page, which belongs to no thread.
interface AppStackPanelProps {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef | null;
  readonly activeThread: {
    readonly branch: string | null;
    readonly worktreePath: string | null;
  } | null;
  readonly activeProject: {
    readonly title: string;
    readonly workspaceRoot: string;
    readonly environmentId: EnvironmentId;
  } | null;
  readonly workspaceRoot: string | null;
  readonly gitCwd: string | null;
  readonly openPreview: OpenPreviewMutation | null;
}

interface StartPathChoice {
  readonly label: string;
  readonly path: string;
}

type StackPendingAction = "start" | "stop" | "restart" | "delete" | "protect";

const STATUS_FILTER_LABELS: Record<AppStackStatusFilter, string> = {
  all: "All",
  running: "Running",
  stopped: "Stopped",
  error: "Error",
};

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function trimKubernetesNamespace(value: string, fallback: string): string {
  const trimmed = value
    .slice(0, KUBERNETES_NAMESPACE_MAX_LENGTH)
    .replace(/-+$/u, "")
    .replace(/^-+/u, "");
  return trimmed.length > 0 ? trimmed : fallback;
}

function normalizeKubernetesNamespace(value: string, fallback = "app-dev"): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, "-")
    .replace(/-+/gu, "-")
    .replace(/^-+|-+$/gu, "");

  return trimKubernetesNamespace(normalized, fallback);
}

function stackRepoBranchLabel(stack: AppStack): string | null {
  const repo = nonEmpty(stack.repoName);
  const branch = nonEmpty(stack.branchName);
  if (repo && branch) return `${repo} / ${branch}`;
  return repo ?? branch;
}

function actionErrorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message
    : "The App Stack action failed.";
}

function sameStringSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  return left.size === right.size && [...left].every((value) => right.has(value));
}

function StatusBadge({ status }: { readonly status: AppStack["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full border px-2 text-2xs font-medium",
        status === "running" && "border-success/30 bg-success/10 text-success-foreground",
        status === "error" && "border-destructive/30 bg-destructive/10 text-destructive",
        status === "stopped" && "border-border bg-muted text-muted-foreground",
        isTransitioningAppStackStatus(status) &&
          "border-warning/30 bg-warning/10 text-warning-foreground",
      )}
    >
      {status}
    </span>
  );
}

function EmptyPanelState(props: { readonly title: string; readonly description: string }) {
  return (
    <div className="flex min-h-38 items-center justify-center rounded-lg border border-dashed border-border p-5 text-center">
      <div className="max-w-sm">
        <BoxesIcon className="mx-auto mb-3 size-7 text-muted-foreground" />
        <div className="text-sm font-medium">{props.title}</div>
        <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {props.description}
        </div>
      </div>
    </div>
  );
}

/** A URL the stack serves, written out so it can be read, copied and opened. */
function StackUrl(props: { readonly label: string; readonly url: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "stack URL",
      unavailableMessage: msg("Clipboard API is unavailable while copying the stack URL."),
      failureMessage: msg("Failed to copy the stack URL to the clipboard."),
    },
  });
  return (
    <div className="flex min-w-0 items-start gap-1">
      <a
        href={props.url}
        target="_blank"
        rel="noreferrer"
        className="min-w-0 flex-1 break-all font-mono text-2xs leading-5 text-primary hover:underline"
        aria-label={gt`Open ${{ label: props.label }}: ${{ url: props.url }}`}
      >
        {props.url}
      </a>
      <Button
        size="icon-xs"
        variant="ghost"
        onClick={() => copyToClipboard(props.url)}
        aria-label={gt`Copy the ${{ label: props.label }} URL`}
      >
        {isCopied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
      </Button>
    </div>
  );
}

/** The stack's frontend, or each bundled app's frontend, shown even while the row is collapsed. */
function StackFrontendUrls(props: { readonly targets: ReadonlyArray<AppStack> }) {
  const links = props.targets.flatMap((target) => {
    const preview = primaryPreviewForStack(target);
    if (preview === null) return [];
    const label =
      props.targets.length > 1 && target.app
        ? `${target.app} ${preview.serviceName}`
        : preview.serviceName;
    return [{ key: `${target.id}:${preview.url}`, label, url: preview.url }];
  });
  if (links.length === 0) return null;
  return (
    <div className="mt-2 space-y-0.5">
      {links.map((link) => (
        <div key={link.key} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
          <span className="text-2xs leading-5 text-muted-foreground">{link.label}</span>
          <StackUrl label={link.label} url={link.url} />
        </div>
      ))}
    </div>
  );
}

function StackServices({ stack }: { readonly stack: AppStack }) {
  const services = stack.services ?? [];
  if (services.length === 0) {
    return <div className="text-xs text-muted-foreground">No services reported.</div>;
  }
  return (
    <div className="space-y-1.5">
      {services.map((service) => {
        const previewUrl = previewUrlForService(service, stack);
        return (
          <div key={service.name} className="min-w-0 rounded-md bg-muted/40 px-2 py-1.5">
            <div className="truncate text-xs font-medium">{service.name}</div>
            <div className="truncate text-2xs text-muted-foreground">
              {service.status}
              {service.containerPort ? ` · :${service.containerPort}` : ""}
              {service.health ? ` · ${service.health}` : ""}
            </div>
            {previewUrl ? <StackUrl label={service.name} url={previewUrl} /> : null}
          </div>
        );
      })}
    </div>
  );
}

/** The apps a platform record started, each with its status and frontend. */
// Copies the password of the stack's seeded test users without showing it.
function StackTestPasswordButton(props: { readonly password: string; readonly stackName: string }) {
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "test password",
      unavailableMessage: msg("Clipboard API is unavailable while copying test password."),
      failureMessage: msg("Failed to copy test password to the clipboard."),
    },
  });
  return (
    <Button
      size="xs"
      variant="ghost"
      onClick={() => copyToClipboard(props.password)}
      aria-label={`Copy the test users' password for ${props.stackName}`}
      title="Password of this stack's seeded test users, unique to this stack"
    >
      {isCopied ? <CheckIcon className="size-3.5" /> : <KeyRoundIcon className="size-3.5" />}
      Test password
    </Button>
  );
}

/** The apps a platform record started, each with its services, URLs and pods. */
function PlatformMembers(props: {
  readonly members: ReadonlyArray<AppStack>;
  readonly inspectedStackId: string | null;
  readonly onInspect: (member: AppStack) => void;
  readonly renderInspect: (member: AppStack) => ReactNode;
}) {
  const gt = useGT();
  if (props.members.length === 0) {
    return <div className="text-xs text-muted-foreground">No apps reported.</div>;
  }
  return (
    <div className="space-y-3">
      {props.members.map((member) => {
        const name = member.app ?? member.id;
        const inspected = props.inspectedStackId === member.id;
        return (
          <div key={member.id} className="space-y-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-xs font-medium">{name}</span>
              <StatusBadge status={member.status} />
              <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
                {member.namespace ? `namespace ${member.namespace}` : "namespace pending"}
              </span>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => props.onInspect(member)}
                data-pressed={inspected ? "" : undefined}
                aria-label={gt`Inspect Kubernetes pods and logs for ${{ name }}`}
              >
                <Rows3Icon className="size-3.5" />
                <T>Pods</T>
              </Button>
            </div>
            <StackServices stack={member} />
            {inspected ? props.renderInspect(member) : null}
          </div>
        );
      })}
    </div>
  );
}

/** The compose services of one checked app; unchecked ones are left out. */
function BundleMemberServices(props: {
  readonly member: AppStackBundlePlanMember;
  readonly omitted: ReadonlyArray<string>;
  readonly onToggle: (service: string, included: boolean) => void;
}) {
  const services = props.member.services ?? [];
  if (services.length === 0) return null;
  const included = services.filter((service) => !props.omitted.includes(service));
  return (
    <div className="ml-7 flex flex-wrap gap-x-3 gap-y-1 pb-1">
      {services.map((service) => {
        const checked = !props.omitted.includes(service);
        return (
          <label key={service} className="flex items-center gap-1.5 text-2xs">
            <Checkbox
              checked={checked}
              // The controller refuses an app with every service left out.
              disabled={checked && included.length === 1}
              onCheckedChange={(next) => props.onToggle(service, Boolean(next))}
            />
            {service}
          </label>
        );
      })}
    </div>
  );
}

function PodPhaseBadge({ phase }: { readonly phase: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full border px-2 text-2xs font-medium",
        phase === "Running" && "border-success/30 bg-success/10 text-success-foreground",
        phase === "Failed" && "border-destructive/30 bg-destructive/10 text-destructive",
        phase === "Pending" && "border-warning/30 bg-warning/10 text-warning-foreground",
        phase !== "Running" &&
          phase !== "Failed" &&
          phase !== "Pending" &&
          "border-border bg-muted text-muted-foreground",
      )}
    >
      {phase}
    </span>
  );
}

function podOwnerLabel(pod: AppStackPod): string | null {
  const ownerName = nonEmpty(pod.ownerName);
  const ownerKind = nonEmpty(pod.ownerKind);
  if (ownerName && ownerKind) return `${ownerKind} ${ownerName}`;
  return ownerName ?? ownerKind;
}

function StackKubernetesInspect(props: {
  readonly stack: AppStack;
  readonly pods: ReadonlyArray<AppStackPod>;
  readonly podsError: string | null;
  readonly podsPending: boolean;
  readonly logs: AppStackGetPodLogsResult | null;
  readonly logsError: string | null;
  readonly logsPending: boolean;
  readonly selectedPodName: string | null;
  readonly selectedContainerName: string | null;
  readonly onSelectPod: (pod: AppStackPod) => void;
  readonly onSelectContainer: (containerName: string) => void;
  readonly onRefresh: () => void;
}) {
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "pod logs",
      unavailableMessage: msg("Clipboard API is unavailable while copying pod logs."),
      failureMessage: msg("Failed to copy pod logs to the clipboard."),
    },
  });
  const selectedPod =
    props.pods.find((pod) => pod.name === props.selectedPodName) ?? props.pods[0] ?? null;
  const selectedContainerName =
    selectedPod?.containers.find((container) => container.name === props.selectedContainerName)
      ?.name ??
    selectedPod?.containers[0]?.name ??
    null;
  const logText = props.logs?.logs ?? "";

  return (
    <div className="mt-3 space-y-3 rounded-md border border-border/70 bg-background/60 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium">
          <Rows3Icon className="size-3.5 text-muted-foreground" />
          <span>Pods</span>
        </div>
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={props.onRefresh}
          disabled={props.podsPending || props.logsPending}
          aria-label="Refresh pods and logs"
        >
          <RefreshCwIcon
            className={cn("size-3.5", (props.podsPending || props.logsPending) && "animate-spin")}
          />
        </Button>
      </div>

      {props.podsError ? (
        <div className="rounded-md border border-destructive/25 bg-destructive/5 p-2 text-xs text-destructive">
          {props.podsError}
        </div>
      ) : props.podsPending && props.pods.length === 0 ? (
        <div className="flex items-center gap-2 rounded-md bg-muted/40 px-2 py-2 text-xs text-muted-foreground">
          <LoaderIcon className="size-3.5 animate-spin" />
          Loading pods
        </div>
      ) : props.pods.length === 0 ? (
        <div className="rounded-md bg-muted/40 px-2 py-2 text-xs text-muted-foreground">
          No pods reported.
        </div>
      ) : (
        <div className="space-y-1.5">
          {props.pods.map((pod) => {
            const owner = podOwnerLabel(pod);
            const selected = pod.name === selectedPod?.name;
            const preview = previewForPod(pod, props.stack);
            return (
              <div
                key={pod.name}
                className={cn(
                  "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border px-2 py-1.5 text-left transition-colors",
                  selected
                    ? "border-primary/35 bg-primary/8"
                    : "border-transparent bg-muted/40 hover:bg-accent",
                )}
              >
                <button
                  type="button"
                  className="min-w-0 text-left"
                  onClick={() => props.onSelectPod(pod)}
                >
                  <span className="block truncate text-xs font-medium">{pod.name}</span>
                  <span className="block truncate text-2xs text-muted-foreground">
                    {pod.readyContainerCount}/{pod.totalContainerCount} ready
                    {pod.restartCount > 0 ? ` · ${pod.restartCount} restarts` : ""}
                    {owner ? ` · ${owner}` : ""}
                  </span>
                </button>
                <PodPhaseBadge phase={pod.phase} />
                {preview ? (
                  <div className="col-span-2">
                    <StackUrl label={preview.serviceName} url={preview.url} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {selectedPod ? (
        <div className="space-y-2">
          {selectedPod.containers.length > 1 ? (
            <div className="flex flex-wrap gap-1">
              {selectedPod.containers.map((container) => (
                <button
                  key={container.name}
                  type="button"
                  className={cn(
                    "max-w-full truncate rounded-md border px-2 py-1 text-2xs transition-colors",
                    container.name === selectedContainerName
                      ? "border-primary/35 bg-primary/8 text-primary"
                      : "border-border/70 bg-muted/40 text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                  onClick={() => props.onSelectContainer(container.name)}
                >
                  {container.name}
                </button>
              ))}
            </div>
          ) : null}

          <div className="rounded-md border border-border/70 bg-background">
            <div className="flex min-w-0 items-center justify-between gap-2 border-b border-border/70 px-2 py-1.5">
              <div className="flex min-w-0 items-center gap-2 text-xs font-medium">
                <ScrollTextIcon className="size-3.5 text-muted-foreground" />
                <span className="truncate">
                  {selectedPod.name}
                  {selectedContainerName ? ` / ${selectedContainerName}` : ""}
                </span>
              </div>
              <Button
                size="icon-xs"
                variant="ghost"
                onClick={() => copyToClipboard(logText)}
                disabled={logText.length === 0}
                aria-label="Copy pod logs"
              >
                {isCopied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
              </Button>
            </div>
            {props.logsError ? (
              <div className="p-2 text-xs text-destructive">{props.logsError}</div>
            ) : props.logsPending && !props.logs ? (
              <div className="flex items-center gap-2 p-2 text-xs text-muted-foreground">
                <LoaderIcon className="size-3.5 animate-spin" />
                Loading logs
              </div>
            ) : (
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words p-2 font-mono text-2xs leading-relaxed text-foreground/80">
                {logText.length > 0 ? logText : "No log lines returned."}
              </pre>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AppStackPanel(props: AppStackPanelProps) {
  const gt = useGT();
  const currentWorktreePath = useMemo(
    () =>
      resolveCurrentStackPath({
        activeThreadWorktreePath: props.activeThread?.worktreePath,
        gitCwd: props.gitCwd,
        workspaceRoot: props.workspaceRoot,
      }) ??
      props.workspaceRoot ??
      "",
    [props.activeThread?.worktreePath, props.gitCwd, props.workspaceRoot],
  );
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createVariant, setCreateVariant] = useState<AppStackVariant>("dev");
  const [manualPath, setManualPath] = useState(currentWorktreePath);
  const [manualNamespace, setManualNamespace] = useState("");
  // Platform apps checked to run from their worktrees on the branch, and the
  // compose services left out, by app. Each holds for the worktree and
  // variant it was made for; until then the plan's default applies: every
  // app for a platform worktree, none besides its own for an app worktree.
  const [bundleChoice, setBundleChoice] = useState<{
    readonly key: string;
    readonly apps: ReadonlySet<string>;
  } | null>(null);
  const [omittedChoice, setOmittedChoice] = useState<{
    readonly key: string;
    readonly services: AppStackOmittedServices;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<AutoCreateNotice | null>(null);
  const [pendingActions, setPendingActions] = useState<ReadonlyMap<string, StackPendingAction>>(
    () => new Map(),
  );
  const [expandedStackIds, setExpandedStackIds] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedStackIds, setSelectedStackIds] = useState<ReadonlySet<string>>(() => new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<AppStackStatusFilter>("all");
  const selectionAnchorId = useRef<string | null>(null);
  // Base UI reports the hidden input's change event, which carries no modifier keys.
  const extendSelectionRange = useRef(false);
  const [inspectedStackId, setInspectedStackId] = useState<string | null>(null);
  const [selectedPodName, setSelectedPodName] = useState<string | null>(null);
  const [selectedContainerName, setSelectedContainerName] = useState<string | null>(null);
  const serverConfigs = useServerConfigs();
  const previewSupported =
    props.threadRef !== null &&
    props.openPreview !== null &&
    isPreviewSupportedInRuntime(serverConfigs.get(props.environmentId));

  useEffect(() => {
    const normalizedCurrentPath = normalizeWorktreePath(currentWorktreePath);
    const normalizedGitCwd = normalizeWorktreePath(props.gitCwd ?? "");
    setManualPath((current) => {
      const normalizedManualPath = normalizeWorktreePath(current);
      if (normalizedManualPath.length === 0) return currentWorktreePath;
      if (
        normalizedGitCwd.length > 0 &&
        normalizedManualPath === normalizedGitCwd &&
        normalizedManualPath !== normalizedCurrentPath
      ) {
        return currentWorktreePath;
      }
      if (
        normalizedCurrentPath.length > 0 &&
        normalizedManualPath !== normalizedCurrentPath &&
        isSameOrChildStackPath(normalizedManualPath, normalizedCurrentPath)
      ) {
        return currentWorktreePath;
      }
      return current;
    });
  }, [currentWorktreePath, props.gitCwd]);

  const statusQuery = useEnvironmentQuery(
    appStackEnvironment.status({
      environmentId: props.environmentId,
      input: {},
    }),
  );
  const stackBackendEnabled = statusQuery.data?.enabled === true;
  const currentPath = normalizeWorktreePath(currentWorktreePath);
  const targetPath = normalizeWorktreePath(manualPath);
  const submittedPath = targetPath || currentPath;
  const submittedNamespace = submittedPath
    ? manualNamespace.trim()
      ? normalizeKubernetesNamespace(manualNamespace)
      : deriveAppStackNamespaceFromPath(submittedPath, createVariant)
    : null;
  const submittedPathStartKey = submittedPath
    ? `create:${submittedPath}:${submittedNamespace ?? ""}:${createVariant}`
    : null;
  const startPathChoices = useMemo(() => {
    const choices: StartPathChoice[] = [];
    const seen = new Set<string>();
    const addChoice = (label: string, path: string | null | undefined) => {
      const normalizedPath = normalizeWorktreePath(path ?? "");
      if (!normalizedPath || seen.has(normalizedPath)) return;
      seen.add(normalizedPath);
      choices.push({ label, path: normalizedPath });
    };

    addChoice("Active worktree", props.activeThread?.worktreePath);
    addChoice("Workspace root", props.workspaceRoot);
    addChoice("Git cwd", props.gitCwd);
    return choices;
  }, [props.activeThread?.worktreePath, props.gitCwd, props.workspaceRoot]);
  const browsePath = manualPath.trim();
  const browseQuery = useEnvironmentQuery(
    isCreateOpen && browsePath.length > 0
      ? filesystemEnvironment.browse({
          environmentId: props.environmentId,
          input: {
            partialPath: browsePath,
            ...(props.workspaceRoot ? { cwd: props.workspaceRoot } : {}),
          },
        })
      : null,
  );
  const browseEntries = (browseQuery.data?.entries ?? []).slice(0, 8);
  const browseParentPath =
    browsePath.length > 0 ? getBrowseParentPath(ensureBrowseDirectoryPath(browsePath)) : null;
  // Fails for a worktree whose contract names neither a platform app nor
  // `platform`, and on controllers that predate bundles; it then starts alone.
  const bundlePlanQuery = useEnvironmentQuery(
    isCreateOpen && stackBackendEnabled && submittedPath
      ? appStackEnvironment.bundlePlan({
          environmentId: props.environmentId,
          input: {
            worktreePath: submittedPath,
            gitBranch: props.activeThread?.branch ?? null,
            variant: createVariant,
          },
        })
      : null,
  );
  const bundlePlan = bundlePlanQuery.data ?? null;
  const isPlatformPlan = bundlePlan?.platform === true;
  const choiceKey = `${submittedPath}\u0000${createVariant}`;
  const bundleSelection = useMemo(
    () =>
      bundleChoice?.key === choiceKey
        ? bundleChoice.apps
        : defaultAppStackBundleSelection(bundlePlan),
    [bundleChoice, bundlePlan, choiceKey],
  );
  const omittedServices = useMemo(
    () => (omittedChoice?.key === choiceKey ? omittedChoice.services : {}),
    [choiceKey, omittedChoice],
  );
  const startShape = useMemo(
    () => appStackStartShape(bundlePlan, bundleSelection, omittedServices),
    [bundlePlan, bundleSelection, omittedServices],
  );
  const submittedBundle = startShape?.bundle ?? [];
  const missingBundleMembers = useMemo(
    () => missingAppStackBundleMembers(bundlePlan, bundleSelection),
    [bundlePlan, bundleSelection],
  );
  const currentStackQuery = useEnvironmentQuery(
    stackBackendEnabled && currentPath
      ? appStackEnvironment.byWorktree({
          environmentId: props.environmentId,
          input: { worktreePath: currentPath },
        })
      : null,
  );
  const listQuery = useEnvironmentQuery(
    stackBackendEnabled
      ? appStackEnvironment.list({
          environmentId: props.environmentId,
          input: {},
        })
      : null,
  );
  const podsQuery = useEnvironmentQuery(
    stackBackendEnabled && inspectedStackId !== null
      ? appStackEnvironment.listPods({
          environmentId: props.environmentId,
          input: { stackId: inspectedStackId },
        })
      : null,
  );
  const selectedPod =
    podsQuery.data?.pods.find((pod) => pod.name === selectedPodName) ??
    podsQuery.data?.pods[0] ??
    null;
  const selectedLogContainerName =
    selectedPod?.containers.find((container) => container.name === selectedContainerName)?.name ??
    selectedPod?.containers[0]?.name ??
    null;
  const podLogsQuery = useEnvironmentQuery(
    stackBackendEnabled && inspectedStackId !== null && selectedPod !== null
      ? appStackEnvironment.getPodLogs({
          environmentId: props.environmentId,
          input: {
            stackId: inspectedStackId,
            podName: selectedPod.name,
            containerName: selectedLogContainerName,
            tailLines: 300,
          },
        })
      : null,
  );

  useEffect(() => {
    if (inspectedStackId === null) return;
    const pods = podsQuery.data?.pods ?? [];
    if (pods.length === 0) {
      if (selectedPodName !== null) setSelectedPodName(null);
      if (selectedContainerName !== null) setSelectedContainerName(null);
      return;
    }
    const nextPod =
      pods.find((pod) => pod.name === selectedPodName) ??
      pods.find((pod) => pod.phase === "Running") ??
      pods[0];
    if (nextPod && nextPod.name !== selectedPodName) {
      setSelectedPodName(nextPod.name);
      setSelectedContainerName(nextPod.containers[0]?.name ?? null);
    }
  }, [inspectedStackId, podsQuery.data?.pods, selectedContainerName, selectedPodName]);

  useEffect(() => {
    if (selectedPod === null) return;
    const containerExists =
      selectedContainerName !== null &&
      selectedPod.containers.some((container) => container.name === selectedContainerName);
    if (!containerExists) {
      setSelectedContainerName(selectedPod.containers[0]?.name ?? null);
    }
  }, [selectedContainerName, selectedPod]);

  const autoCreateStack = useAtomCommand(appStackEnvironment.autoCreate, {
    reportFailure: false,
  });
  const stopStack = useAtomCommand(appStackEnvironment.stop, { reportFailure: false });
  const restartStack = useAtomCommand(appStackEnvironment.restart, { reportFailure: false });
  const setStackProtected = useAtomCommand(appStackEnvironment.setProtected, {
    reportFailure: false,
  });
  const deleteStack = useAtomCommand(appStackEnvironment.delete, { reportFailure: false });
  const createBundleWorktrees = useAtomCommand(appStackEnvironment.createBundleWorktrees, {
    reportFailure: false,
  });

  const refreshStacks = useCallback(() => {
    statusQuery.refresh();
    currentStackQuery.refresh();
    listQuery.refresh();
    podsQuery.refresh();
    podLogsQuery.refresh();
  }, [currentStackQuery, listQuery, podLogsQuery, podsQuery, statusQuery]);

  const pollTransitioningStacks = shouldPollAppStacks(
    currentStackQuery.data?.stack,
    listQuery.data?.stacks ?? [],
  );
  useEffect(() => {
    if (!pollTransitioningStacks) return;
    const interval = window.setInterval(refreshStacks, 2_500);
    return () => window.clearInterval(interval);
  }, [pollTransitioningStacks, refreshStacks]);

  const listedStacks = useMemo(() => listQuery.data?.stacks ?? [], [listQuery.data?.stacks]);
  const currentStack =
    currentStackQuery.data?.stack ??
    listedStacks.find((stack) => normalizeWorktreePath(stack.worktreePath) === currentPath) ??
    null;
  const stacks = useMemo(
    () =>
      orderAppStacksForPanel({
        currentStack,
        listedStacks,
        currentWorktreePath: currentPath,
      }),
    [currentPath, currentStack, listedStacks],
  );
  const statusFilterCounts = appStackStatusFilterCounts(stacks);
  const visibleStacks = stacks.filter((stack) => appStackMatchesStatusFilter(stack, statusFilter));
  const selectionState = appStackSelectionState(selectedStackIds, visibleStacks);
  const selectedStacks = visibleStacks.filter((stack) => selectedStackIds.has(stack.id));
  const selectedStackHasPendingAction = selectedStacks.some((stack) =>
    pendingActions.has(stack.id),
  );

  useEffect(() => {
    setSelectedStackIds((current) => {
      const reconciled = reconcileAppStackIds(current, visibleStacks);
      return sameStringSet(current, reconciled) ? current : reconciled;
    });
    setExpandedStackIds((current) => {
      const reconciled = reconcileAppStackIds(current, stacks);
      return sameStringSet(current, reconciled) ? current : reconciled;
    });
  }, [stacks, visibleStacks]);

  const setPendingAction = useCallback((key: string, action: StackPendingAction | null) => {
    setPendingActions((current) => {
      const next = new Map(current);
      if (action === null) next.delete(key);
      else next.set(key, action);
      return next;
    });
  }, []);

  const runStart = useCallback(
    async (
      worktreePath: string,
      sourceStack?: AppStack | null,
      requestedNamespace?: string | null,
      requestedVariant?: AppStackVariant | null,
      bundle?: ReadonlyArray<string>,
      omitServices?: AppStackOmittedServices,
    ) => {
      const normalizedPath = normalizeWorktreePath(worktreePath);
      if (!normalizedPath) return;
      const namespace =
        nonEmpty(sourceStack?.namespace) ??
        (requestedNamespace ? normalizeKubernetesNamespace(requestedNamespace) : null);
      // A restarted stack keeps its contract; only a new stack takes the form's choice.
      const variant = sourceStack
        ? (sourceStack.variant ?? appStackVariantForComposePath(sourceStack.composePath))
        : (requestedVariant ?? "dev");
      const key = sourceStack?.id ?? `create:${normalizedPath}:${namespace ?? ""}:${variant}`;
      const branch = sourceStack?.branchName ?? props.activeThread?.branch ?? null;
      setPendingAction(key, "start");
      setActionError(null);
      setActionNotice(null);
      try {
        const result = await autoCreateStack({
          environmentId: props.environmentId,
          input: {
            worktreePath: normalizedPath,
            displayName: sourceStack?.displayName ?? appStackDisplayName(normalizedPath, branch),
            gitBranch: branch,
            namespace,
            variant,
            ...(bundle && bundle.length > 0 ? { bundle: [...bundle] } : {}),
            ...(omitServices === undefined ? {} : { omitServices }),
          },
        });
        if (result._tag === "Failure") {
          if (!isAtomCommandInterrupted(result)) {
            setActionError(actionErrorMessage(squashAtomCommandFailure(result)));
          }
          return;
        }
        const notice = autoCreateNotice(result.value);
        setActionNotice(notice);
        const noticeStackId = notice?.stackId;
        if (noticeStackId) {
          setInspectedStackId(noticeStackId);
          setExpandedStackIds((current) => new Set(current).add(noticeStackId));
        }
        refreshStacks();
        if (!sourceStack) {
          setIsCreateOpen(false);
        }
      } finally {
        setPendingAction(key, null);
      }
    },
    [
      autoCreateStack,
      props.activeThread?.branch,
      props.environmentId,
      refreshStacks,
      setPendingAction,
    ],
  );

  const runStop = useCallback(
    async (stack: AppStack) => {
      setPendingAction(stack.id, "stop");
      setActionError(null);
      try {
        const result = await stopStack({
          environmentId: props.environmentId,
          input: { stackId: stack.id },
        });
        if (result._tag === "Failure") {
          if (!isAtomCommandInterrupted(result)) {
            setActionError(actionErrorMessage(squashAtomCommandFailure(result)));
          }
          return;
        }
        refreshStacks();
      } finally {
        setPendingAction(stack.id, null);
      }
    },
    [props.environmentId, refreshStacks, setPendingAction, stopStack],
  );

  const runToggleProtection = useCallback(
    async (stack: AppStack) => {
      const { nextProtected } = appStackProtectionAction(stack);
      setPendingAction(stack.id, "protect");
      setActionError(null);
      try {
        const result = await setStackProtected({
          environmentId: props.environmentId,
          input: { stackId: stack.id, protected: nextProtected },
        });
        if (result._tag === "Failure") {
          if (!isAtomCommandInterrupted(result)) {
            setActionError(actionErrorMessage(squashAtomCommandFailure(result)));
          }
          return;
        }
        refreshStacks();
      } finally {
        setPendingAction(stack.id, null);
      }
    },
    [props.environmentId, refreshStacks, setPendingAction, setStackProtected],
  );

  const runRestart = useCallback(
    async (stack: AppStack) => {
      setPendingAction(stack.id, "restart");
      setActionError(null);
      try {
        const result = await restartStack({
          environmentId: props.environmentId,
          input: { stackId: stack.id },
        });
        if (result._tag === "Failure") {
          if (!isAtomCommandInterrupted(result)) {
            setActionError(actionErrorMessage(squashAtomCommandFailure(result)));
          }
          return;
        }
        refreshStacks();
      } finally {
        setPendingAction(stack.id, null);
      }
    },
    [props.environmentId, refreshStacks, restartStack, setPendingAction],
  );

  const executeDelete = useCallback(
    async (stack: AppStack): Promise<string | null> => {
      setPendingAction(stack.id, "delete");
      try {
        const result = await deleteStack({
          environmentId: props.environmentId,
          input: { stackId: stack.id },
        });
        if (result._tag === "Failure") {
          return isAtomCommandInterrupted(result)
            ? "The delete action was interrupted."
            : actionErrorMessage(squashAtomCommandFailure(result));
        }
        return null;
      } catch (error) {
        return actionErrorMessage(error);
      } finally {
        setPendingAction(stack.id, null);
      }
    },
    [deleteStack, props.environmentId, setPendingAction],
  );

  const runDelete = useCallback(
    async (stack: AppStack) => {
      if (
        !window.confirm(
          `Delete App Stack "${displayStackName(stack)}"? This will remove its Kubernetes namespace.`,
        )
      ) {
        return;
      }
      setActionError(null);
      const failure = await executeDelete(stack);
      if (failure) {
        setActionError(failure);
        return;
      }
      setSelectedStackIds((current) => {
        const next = new Set(current);
        next.delete(stack.id);
        return next;
      });
      setExpandedStackIds((current) => {
        const next = new Set(current);
        next.delete(stack.id);
        return next;
      });
      if (inspectedStackId === stack.id) setInspectedStackId(null);
      refreshStacks();
    },
    [executeDelete, inspectedStackId, refreshStacks],
  );

  const runBulkDelete = useCallback(async () => {
    if (selectedStacks.length === 0 || selectedStackHasPendingAction || isBulkDeleting) return;
    if (!window.confirm(appStackBulkDeleteConfirmation(selectedStacks.length))) return;

    setIsBulkDeleting(true);
    setActionError(null);
    try {
      const failures = await deleteAppStacks(selectedStacks, executeDelete);
      const failedIds = new Set(failures.map(({ stack }) => stack.id));
      const succeededIds = new Set(
        selectedStacks.filter((stack) => !failedIds.has(stack.id)).map((stack) => stack.id),
      );
      setSelectedStackIds(failedIds);
      setExpandedStackIds((current) => {
        const next = new Set(current);
        for (const id of succeededIds) next.delete(id);
        return next;
      });
      if (inspectedStackId && succeededIds.has(inspectedStackId)) setInspectedStackId(null);
      setActionError(appStackBulkDeleteFailureMessage(failures, selectedStacks.length));
      refreshStacks();
    } finally {
      setIsBulkDeleting(false);
    }
  }, [
    executeDelete,
    inspectedStackId,
    isBulkDeleting,
    refreshStacks,
    selectedStackHasPendingAction,
    selectedStacks,
  ]);

  const openPreview = useCallback(
    async (candidate: PreviewCandidate) => {
      if (!previewSupported || props.threadRef === null || props.openPreview === null) return;
      setActionError(null);
      const result = await openUrlInPreview({
        threadRef: props.threadRef,
        url: candidate.url,
        openPreview: props.openPreview,
      });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        setActionError(actionErrorMessage(squashAtomCommandFailure(result)));
      }
    },
    [previewSupported, props.openPreview, props.threadRef],
  );

  const runCreateStart = useCallback(() => {
    if (!stackBackendEnabled || !submittedPath || submittedPathStartKey === null) return;
    if (startShape === null || pendingActions.has(submittedPathStartKey)) return;
    void runStart(
      submittedPath,
      null,
      submittedNamespace,
      createVariant,
      startShape.bundle,
      startShape.omitServices,
    );
  }, [
    createVariant,
    pendingActions,
    runStart,
    stackBackendEnabled,
    startShape,
    submittedNamespace,
    submittedPath,
    submittedPathStartKey,
  ]);

  const worktreesKey = submittedPath ? `worktrees:${submittedPath}` : null;
  const runCreateWorktrees = async () => {
    if (!stackBackendEnabled || !submittedPath || worktreesKey === null) return;
    if (pendingActions.has(worktreesKey) || missingBundleMembers.length === 0) return;
    setPendingAction(worktreesKey, "start");
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await createBundleWorktrees({
        environmentId: props.environmentId,
        input: {
          worktreePath: submittedPath,
          gitBranch: props.activeThread?.branch ?? null,
          variant: createVariant,
          bundle: missingBundleMembers.map((member) => member.app),
        },
      });
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) {
          setActionError(actionErrorMessage(squashAtomCommandFailure(result)));
        }
        return;
      }
      const paths = result.value.createdWorktrees.map((worktree) => worktree.worktreePath);
      setActionNotice({
        kind: "created-worktrees",
        message:
          paths.length === 0
            ? "Every checked app already has a worktree on this branch."
            : `Created ${paths.length === 1 ? "a worktree" : "worktrees"}: ${paths.join(", ")}`,
        url: null,
        stackId: null,
      });
      bundlePlanQuery.refresh();
    } finally {
      setPendingAction(worktreesKey, null);
    }
  };

  const browseToPath = useCallback((path: string) => {
    setManualPath(ensureBrowseDirectoryPath(path));
  }, []);

  const toggleInspectStack = useCallback((stack: AppStack) => {
    setInspectedStackId((current) => (current === stack.id ? null : stack.id));
    setSelectedPodName(null);
    setSelectedContainerName(null);
  }, []);

  const selectPod = useCallback((pod: AppStackPod) => {
    setSelectedPodName(pod.name);
    setSelectedContainerName(pod.containers[0]?.name ?? null);
  }, []);

  const toggleStackExpanded = useCallback(
    (stack: AppStack) => {
      const collapsing = expandedStackIds.has(stack.id);
      setExpandedStackIds((current) => {
        const next = new Set(current);
        if (collapsing) next.delete(stack.id);
        else next.add(stack.id);
        return next;
      });
      if (
        collapsing &&
        (inspectedStackId === stack.id ||
          appStackPlatformMembers(stack, listedStacks).some(
            (member) => member.id === inspectedStackId,
          ))
      ) {
        setInspectedStackId(null);
      }
    },
    [expandedStackIds, inspectedStackId, listedStacks],
  );

  const toggleStackSelected = useCallback(
    (stackId: string, selected: boolean, extendRange: boolean) => {
      const ids = extendRange
        ? appStackRangeIds(visibleStacks, selectionAnchorId.current, stackId).filter(
            (id) => !pendingActions.has(id),
          )
        : [stackId];
      selectionAnchorId.current = stackId;
      setSelectedStackIds((current) => {
        const next = new Set(current);
        for (const id of ids) {
          if (selected) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    },
    [pendingActions, visibleStacks],
  );

  const renderInspect = (target: AppStack) => (
    <StackKubernetesInspect
      stack={target}
      pods={podsQuery.data?.pods ?? []}
      podsError={podsQuery.error}
      podsPending={podsQuery.isPending}
      logs={podLogsQuery.data}
      logsError={podLogsQuery.error}
      logsPending={podLogsQuery.isPending}
      selectedPodName={selectedPod?.name ?? selectedPodName}
      selectedContainerName={selectedLogContainerName}
      onSelectPod={selectPod}
      onSelectContainer={setSelectedContainerName}
      onRefresh={() => {
        podsQuery.refresh();
        podLogsQuery.refresh();
      }}
    />
  );

  const renderStackRow = (stack: AppStack) => {
    const isPlatform = stack.platform === true;
    const platformMembers = appStackPlatformMembers(stack, listedStacks);
    // A platform record serves nothing itself; its first app's frontend stands in.
    const preview =
      [stack, ...platformMembers]
        .map(primaryPreviewForStack)
        .find((candidate) => candidate !== null) ?? null;
    const pendingAction = pendingActions.get(stack.id);
    const inspectSelected = inspectedStackId === stack.id;
    const expanded = expandedStackIds.has(stack.id);
    const selected = selectedStackIds.has(stack.id);
    const isCurrent = normalizeWorktreePath(stack.worktreePath) === currentPath;
    const repoBranch = stackRepoBranchLabel(stack);
    const bundleApps = appStackBundleApps(stack, listedStacks);
    const variant = stack.variant ?? appStackVariantForComposePath(stack.composePath);
    const stackName = displayStackName(stack);
    // A stopped bundle starts again in its shape; a plain start would drop
    // the other apps and the services it left out.
    const startsByRestart =
      stack.bundleId != null && (stack.status === "stopped" || stack.status === "error");

    return (
      <div
        key={stack.id}
        className={cn(
          "rounded-lg border bg-card/35 p-3",
          selected ? "border-primary/45 bg-primary/5" : "border-border",
        )}
        data-app-stack-state={expanded ? "expanded" : "collapsed"}
      >
        <div className="flex min-w-0 items-start gap-2">
          <Checkbox
            checked={selected}
            onCheckedChange={(checked) => {
              const extendRange = extendSelectionRange.current;
              extendSelectionRange.current = false;
              toggleStackSelected(stack.id, checked, extendRange);
            }}
            onClickCapture={(event) => {
              extendSelectionRange.current = event.shiftKey;
            }}
            // Shift-click would otherwise extend the page's text selection across rows.
            onMouseDown={(event) => {
              if (event.shiftKey) event.preventDefault();
            }}
            disabled={pendingAction !== undefined || isBulkDeleting}
            aria-label={`Select ${stackName}`}
            className="mt-0.5"
          />
          <button
            type="button"
            className="flex min-w-0 flex-1 items-start gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => toggleStackExpanded(stack)}
            aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} ${stackName}`}
          >
            <ChevronRightIcon
              className={cn(
                "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform",
                expanded && "rotate-90",
              )}
            />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="min-w-0 truncate text-sm font-medium">{stackName}</span>
                <span
                  className={cn(
                    "inline-flex h-5 items-center rounded-full border px-2 text-2xs font-medium uppercase",
                    variant === "prod"
                      ? "border-warning/30 bg-warning/10 text-warning-foreground"
                      : "border-border bg-muted text-muted-foreground",
                  )}
                >
                  {variant}
                </span>
                {isCurrent ? (
                  <span className="inline-flex h-5 items-center rounded-full border border-primary/25 bg-primary/10 px-2 text-2xs font-medium text-primary">
                    Current
                  </span>
                ) : null}
                {isProtectedAppStack(stack) ? (
                  <span className="inline-flex h-5 items-center gap-1 rounded-full border border-border bg-muted px-2 text-2xs font-medium text-muted-foreground">
                    <ShieldCheckIcon className="size-3" />
                    Protected
                  </span>
                ) : null}
                <StatusBadge status={stack.status} />
              </span>
              <span className="mt-1 block truncate text-xs text-muted-foreground">
                {repoBranch ? `${repoBranch} · ` : ""}
                {isPlatform ? "platform · " : ""}
                {bundleApps ? `bundle ${bundleApps.join(" + ")}` : ""}
                {isPlatform
                  ? ""
                  : `${bundleApps ? " · " : ""}${stack.namespace ? `namespace ${stack.namespace}` : "namespace pending"}`}
              </span>
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => void runRestart(stack)}
              disabled={pendingAction !== undefined}
              aria-label={`Restart ${stackName}`}
            >
              {pendingAction === "restart" ? (
                <LoaderIcon className="size-3.5 animate-spin" />
              ) : (
                <RotateCcwIcon />
              )}
            </Button>
            <Button
              size="icon-xs"
              variant="ghost-destructive"
              onClick={() => void runDelete(stack)}
              disabled={pendingAction !== undefined}
              aria-label={`Delete ${stackName}`}
            >
              {pendingAction === "delete" ? (
                <LoaderIcon className="size-3.5 animate-spin" />
              ) : (
                <Trash2Icon />
              )}
            </Button>
          </div>
        </div>

        <div className="ml-11">
          <StackFrontendUrls targets={isPlatform ? platformMembers : [stack]} />
        </div>

        {expanded ? (
          <div className="mt-3 border-t border-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-1">
              {preview && previewSupported ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => void openPreview(preview)}
                  aria-label={gt`Open ${{ service: preview.serviceName }} for ${{ stackName }} in the browser panel`}
                >
                  <PanelRightIcon className="size-3.5" />
                  <T>Browser</T>
                </Button>
              ) : null}
              {stack.testPassword ? (
                <StackTestPasswordButton password={stack.testPassword} stackName={stackName} />
              ) : null}
              {isPlatform ? null : (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => toggleInspectStack(stack)}
                  data-pressed={inspectSelected ? "" : undefined}
                  aria-label={`Inspect Kubernetes pods and logs for ${stackName}`}
                >
                  <Rows3Icon className="size-3.5" />
                  Inspect
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  void (startsByRestart ? runRestart(stack) : runStart(stack.worktreePath, stack))
                }
                disabled={pendingAction !== undefined}
                aria-label={`Start ${stackName}`}
              >
                {pendingAction === "start" ? (
                  <LoaderIcon className="size-3.5 animate-spin" />
                ) : (
                  <PlayIcon />
                )}
                Start
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => void runStop(stack)}
                disabled={stack.status === "stopped" || pendingAction !== undefined}
                aria-label={`Stop ${stackName}`}
              >
                {pendingAction === "stop" ? (
                  <LoaderIcon className="size-3.5 animate-spin" />
                ) : (
                  <PowerIcon />
                )}
                Stop
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => void runToggleProtection(stack)}
                disabled={pendingAction !== undefined}
                data-pressed={isProtectedAppStack(stack) ? "" : undefined}
                aria-pressed={isProtectedAppStack(stack)}
                aria-label={appStackProtectionAction(stack).ariaLabel}
                title="Protected stacks are shed last under memory pressure"
              >
                {pendingAction === "protect" ? (
                  <LoaderIcon className="size-3.5 animate-spin" />
                ) : isProtectedAppStack(stack) ? (
                  <ShieldCheckIcon className="size-3.5" />
                ) : (
                  <ShieldIcon className="size-3.5" />
                )}
                {appStackProtectionAction(stack).label}
              </Button>
            </div>
            <div className="mt-2 truncate text-xs text-muted-foreground">{stack.worktreePath}</div>
            {stack.lastError ? (
              <div className="mt-2 rounded-md border border-destructive/20 bg-destructive/5 p-2 text-xs text-destructive">
                {stack.lastError}
              </div>
            ) : null}
            <div className="mt-3">
              {isPlatform ? (
                <PlatformMembers
                  members={platformMembers}
                  inspectedStackId={inspectedStackId}
                  onInspect={toggleInspectStack}
                  renderInspect={renderInspect}
                />
              ) : (
                <StackServices stack={stack} />
              )}
            </div>
            {inspectSelected && !isPlatform ? renderInspect(stack) : null}
          </div>
        ) : null}
      </div>
    );
  };

  if (statusQuery.isPending && !statusQuery.data) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-muted-foreground">
        <LoaderIcon className="mr-2 size-4 animate-spin" />
        Loading App Stack
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium">
              <BoxesIcon className="size-4 text-muted-foreground" />
              App Stack
            </div>
            <div className="mt-1 truncate text-xs text-muted-foreground">
              {props.activeProject?.title ?? gt`Every stack in this environment`}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => setIsCreateOpen((open) => !open)}
              data-pressed={isCreateOpen ? "" : undefined}
              aria-label="Start app stack from path"
            >
              <PlusIcon className="size-3.5" />
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={refreshStacks}
              disabled={statusQuery.isPending || listQuery.isPending || currentStackQuery.isPending}
              aria-label="Refresh app stacks"
            >
              <RefreshCwIcon
                className={cn(
                  "size-3.5",
                  (statusQuery.isPending || listQuery.isPending || currentStackQuery.isPending) &&
                    "animate-spin",
                )}
              />
            </Button>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="space-y-4">
          {statusQuery.error ? (
            <div className="flex gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-xs text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              <div>{statusQuery.error}</div>
            </div>
          ) : null}

          {isCreateOpen ? (
            <section className="space-y-3 rounded-lg border border-border bg-card/35 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">New Stack</div>
                  <div className="mt-1 truncate text-xs text-muted-foreground">
                    {props.activeProject?.title ?? gt`Any worktree in this environment`}
                  </div>
                </div>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => setIsCreateOpen(false)}
                  aria-label="Close new stack"
                >
                  <XIcon className="size-3.5" />
                </Button>
              </div>

              <form
                className="grid gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  runCreateStart();
                }}
              >
                <Input
                  value={manualPath}
                  onChange={(event) => setManualPath(event.currentTarget.value)}
                  placeholder={currentPath}
                  className="min-w-0"
                  aria-label="Worktree path"
                />
                <div
                  role="radiogroup"
                  aria-label="Stack variant"
                  className="grid grid-cols-2 gap-0.5 rounded-md border border-border p-0.5"
                >
                  {APP_STACK_VARIANTS.map((variant) => (
                    <button
                      key={variant}
                      type="button"
                      role="radio"
                      aria-checked={createVariant === variant}
                      className={cn(
                        "rounded px-2 py-1 text-xs transition-colors",
                        createVariant === variant
                          ? "bg-accent font-medium"
                          : "text-muted-foreground hover:bg-accent/50",
                      )}
                      onClick={() => setCreateVariant(variant)}
                    >
                      {variant === "dev" ? "Dev (hot reload)" : "Prod (production build)"}
                    </button>
                  ))}
                </div>
                <div className="text-xs text-muted-foreground">
                  {createVariant === "prod"
                    ? "Builds the production image from this worktree and runs it without source mounts. Nothing starts it for you; rebuild after every change."
                    : "Dev servers with hot reload over the mounted worktree."}
                </div>
                {bundlePlan ? (
                  <div className="space-y-1 rounded-md border border-border/70 p-2">
                    <div className="text-xs font-medium">Apps on {bundlePlan.branch}</div>
                    <div className="text-xs text-muted-foreground">
                      Checked apps run from their worktrees on this branch and reach each other.
                      Unchecked apps stay on their standing dev copies. Unchecked services do not
                      start.
                    </div>
                    <AppStackBundleAppChecklist
                      plan={bundlePlan}
                      selected={bundleSelection}
                      onToggle={(app, checked) => {
                        const apps = new Set(bundleSelection);
                        if (checked) apps.add(app);
                        else apps.delete(app);
                        setBundleChoice({ key: choiceKey, apps });
                      }}
                      describe={(member, state) =>
                        appStackBundleMemberDescription(member, {
                          ...state,
                          branch: bundlePlan.branch,
                        })
                      }
                      renderDetails={(member, state) =>
                        state.selected ? (
                          <BundleMemberServices
                            member={member}
                            omitted={omittedServices[member.app] ?? []}
                            onToggle={(service, included) => {
                              const services = new Set(omittedServices[member.app] ?? []);
                              if (included) services.delete(service);
                              else services.add(service);
                              setOmittedChoice({
                                key: choiceKey,
                                services: {
                                  ...omittedServices,
                                  [member.app]: [...services].sort(),
                                },
                              });
                            }}
                          />
                        ) : null
                      }
                    />
                    {missingBundleMembers.length > 0 ? (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="min-w-0 text-xs text-muted-foreground">
                          Start creates the missing worktrees first.
                        </div>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => void runCreateWorktrees()}
                          disabled={
                            !stackBackendEnabled ||
                            (worktreesKey !== null && pendingActions.has(worktreesKey))
                          }
                        >
                          {worktreesKey !== null && pendingActions.has(worktreesKey) ? (
                            <LoaderIcon className="size-3.5 animate-spin" />
                          ) : (
                            <FolderIcon className="size-3.5" />
                          )}
                          Create worktrees only
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                  {isPlatformPlan || submittedBundle.length > 0 ? (
                    <div className="self-center truncate text-xs text-muted-foreground">
                      {startShape === null
                        ? "Check at least one app."
                        : "Each app gets its own namespace."}
                    </div>
                  ) : (
                    <Input
                      value={manualNamespace}
                      onChange={(event) => setManualNamespace(event.currentTarget.value)}
                      placeholder={submittedNamespace ?? "namespace"}
                      className="min-w-0"
                      aria-label="Kubernetes namespace"
                    />
                  )}
                  <Button
                    size="sm"
                    type="submit"
                    disabled={
                      !stackBackendEnabled ||
                      !submittedPath ||
                      startShape === null ||
                      (submittedPathStartKey !== null && pendingActions.has(submittedPathStartKey))
                    }
                  >
                    {submittedPathStartKey !== null &&
                    pendingActions.get(submittedPathStartKey) === "start" ? (
                      <LoaderIcon className="animate-spin" />
                    ) : (
                      <PlayIcon />
                    )}
                    Start
                  </Button>
                </div>
              </form>

              {!stackBackendEnabled ? (
                <div className="flex gap-2 rounded-md border border-warning/25 bg-warning/5 p-2 text-xs text-warning-foreground">
                  <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
                  <div>Enable native app stack handling on the server before starting stacks.</div>
                </div>
              ) : null}

              {startPathChoices.length > 0 ? (
                <div className="space-y-1">
                  {startPathChoices.map((choice) => (
                    <button
                      key={choice.path}
                      type="button"
                      className={cn(
                        "grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent",
                        normalizeWorktreePath(manualPath) === choice.path && "bg-accent/70",
                      )}
                      onClick={() => setManualPath(choice.path)}
                    >
                      <FolderIcon className="size-3.5 text-muted-foreground" />
                      <span className="min-w-0">
                        <span className="block font-medium">{choice.label}</span>
                        <span className="block truncate text-muted-foreground">{choice.path}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              {browsePath.length > 0 ? (
                <div className="overflow-hidden rounded-md border border-border/70">
                  {browseParentPath ? (
                    <button
                      type="button"
                      className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent"
                      onClick={() => setManualPath(browseParentPath)}
                    >
                      <CornerLeftUpIcon className="size-3.5 text-muted-foreground" />
                      <span className="truncate">..</span>
                    </button>
                  ) : null}
                  {browseQuery.error ? (
                    <div className="px-2 py-2 text-xs text-destructive">{browseQuery.error}</div>
                  ) : browseQuery.isPending ? (
                    <div className="flex items-center gap-2 px-2 py-2 text-xs text-muted-foreground">
                      <LoaderIcon className="size-3.5 animate-spin" />
                      Loading directories
                    </div>
                  ) : browseEntries.length > 0 ? (
                    browseEntries.map((entry) => (
                      <button
                        key={entry.fullPath}
                        type="button"
                        className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 border-t border-border/50 px-2 py-1.5 text-left text-xs transition-colors first:border-t-0 hover:bg-accent"
                        onClick={() => browseToPath(entry.fullPath)}
                      >
                        <FolderIcon className="size-3.5 text-muted-foreground" />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{entry.name}</span>
                          <span className="block truncate text-muted-foreground">
                            {entry.fullPath}
                          </span>
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="px-2 py-2 text-xs text-muted-foreground">
                      No matching directories
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          ) : null}

          {actionError ? (
            <div className="flex gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-xs text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              <div>{actionError}</div>
            </div>
          ) : null}

          {actionNotice ? (
            <div className="flex gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              <InfoIcon className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-1">
                <div>{actionNotice.message}</div>
                {actionNotice.url ? (
                  <a
                    href={actionNotice.url}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all underline"
                  >
                    {actionNotice.url}
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}

          {!stackBackendEnabled ? (
            <EmptyPanelState
              title="Stack backend is not configured"
              description="Enable native app stack handling on the server or set T3CODE_APP_STACK_BACKEND_URL to a controller API that serves /api/app-dev-stacks."
            />
          ) : (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="flex min-w-0 cursor-pointer items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <Checkbox
                    checked={selectionState.checked}
                    indeterminate={selectionState.indeterminate}
                    onCheckedChange={(checked) => {
                      setSelectedStackIds(
                        checked ? new Set(visibleStacks.map((stack) => stack.id)) : new Set(),
                      );
                    }}
                    disabled={visibleStacks.length === 0 || isBulkDeleting}
                    aria-label={
                      statusFilter === "all"
                        ? "Select all App Stacks"
                        : `Select all ${STATUS_FILTER_LABELS[statusFilter].toLowerCase()} App Stacks`
                    }
                  />
                  <span>{STATUS_FILTER_LABELS[statusFilter]} Stacks</span>
                </label>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  {(listQuery.isPending || currentStackQuery.isPending) && stacks.length === 0 ? (
                    <LoaderIcon className="size-3.5 animate-spin" />
                  ) : null}
                  <span>{visibleStacks.length}</span>
                </div>
              </div>

              {stacks.length > 0 ? (
                <ToggleGroup
                  aria-label="Filter App Stacks by status"
                  value={[statusFilter]}
                  onValueChange={(value) => {
                    const next = APP_STACK_STATUS_FILTERS.find((filter) => filter === value[0]);
                    if (next) setStatusFilter(next);
                  }}
                >
                  {APP_STACK_STATUS_FILTERS.map((filter) => (
                    <Toggle key={filter} value={filter}>
                      {STATUS_FILTER_LABELS[filter]}
                      <span className="tabular-nums opacity-70">{statusFilterCounts[filter]}</span>
                    </Toggle>
                  ))}
                </ToggleGroup>
              ) : null}

              {selectedStacks.length > 0 ? (
                <div className="flex items-center justify-between gap-2 rounded-md border border-primary/25 bg-primary/5 px-2 py-1.5">
                  <span className="text-xs text-muted-foreground">
                    {selectedStacks.length} selected
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setSelectedStackIds(new Set())}
                      disabled={isBulkDeleting}
                    >
                      <XIcon />
                      Clear
                    </Button>
                    <Button
                      size="xs"
                      variant="destructive-outline"
                      onClick={() => void runBulkDelete()}
                      disabled={isBulkDeleting || selectedStackHasPendingAction}
                    >
                      {isBulkDeleting ? <LoaderIcon className="animate-spin" /> : <Trash2Icon />}
                      Delete {selectedStacks.length}
                    </Button>
                  </div>
                </div>
              ) : null}

              {listQuery.error ? (
                <div className="rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-xs text-destructive">
                  {listQuery.error}
                </div>
              ) : null}
              {visibleStacks.length > 0 ? (
                <div className="space-y-2">{visibleStacks.map(renderStackRow)}</div>
              ) : stacks.length > 0 ? (
                <EmptyPanelState
                  title={`No ${STATUS_FILTER_LABELS[statusFilter].toLowerCase()} stacks`}
                  description="Pick another filter to see the rest."
                />
              ) : (
                <EmptyPanelState
                  title="No app stacks"
                  description="Start stacks from one or more worktrees to run them in parallel namespaces."
                />
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
