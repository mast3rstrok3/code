import { useAtomValue } from "@effect/atom-react";
import {
  normalizeStackWorktreePath,
  resolveCurrentStackPath,
} from "@t3tools/client-runtime/app-stack-logs";
import { isTransitioningAppStackStatus } from "@t3tools/client-runtime/app-stack-panel";
import { showThreadAppStackChip } from "@t3tools/client-runtime/app-stack-presentation";
import {
  type AppStackStartDraft,
  resolveAppStackStart,
} from "@t3tools/client-runtime/app-stack-start";
import type { AppStackStatus, EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useEffect, useEffectEvent, useMemo, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { useIsFocused } from "../../lib/screenState.ts";
import { currentAppState, onAppStateChange } from "../../platform/deviceSignals.ts";
import { appStackEnvironment } from "../../state/appStacks.ts";
import { formatQueryError } from "../../state/forge.ts";
import { useOptionalAtomValue } from "../../state/optionalAtom.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import {
  environmentThreadDetails,
  environmentThreadShells,
  projectAtomOrNone,
} from "../../state/threads.ts";

const TRANSITION_POLL_INTERVAL_MS = 2_500;
const PATH_SETTLE_MS = 400;

/** One query's last answer; a failed refresh keeps `data` and sets `error`. */
export function useAppStackQuery<A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>> | null) {
  const m = useMessages();
  const result = useOptionalAtomValue(atom);
  const data = result === null ? null : AsyncResult.getOrElse(result, () => null);
  return {
    data,
    error: result?._tag === "Failure" ? formatQueryError(result.cause, m) : null,
    loading:
      result !== null &&
      (result._tag === "Initial" || (result._tag === "Failure" && result.waiting && data === null)),
    refresh: () => {
      if (atom !== null) appAtomRegistry.refresh(atom);
    },
  };
}

/**
 * Refreshes when the app returns to the foreground and, while `poll`, every few seconds on the
 * focused screen. An idle stack is never polled.
 */
export function useAppStackRefresh(
  refresh: () => void,
  poll: boolean,
  intervalMs = TRANSITION_POLL_INTERVAL_MS,
) {
  const focused = useIsFocused();
  const onRefresh = useEffectEvent(refresh);
  useEffect(
    () =>
      onAppStateChange((state) => {
        if (state === "active") onRefresh();
      }),
    [],
  );
  const polling = poll && focused;
  useEffect(() => {
    if (!polling) return;
    const interval = setInterval(() => {
      if (currentAppState() === "active") onRefresh();
    }, intervalMs);
    return () => clearInterval(interval);
  }, [polling, intervalMs]);
}

export function useAppStackBackend(environmentId: EnvironmentId) {
  const status = useAppStackQuery(appStackEnvironment.status({ environmentId, input: {} }));
  return { ...status, enabled: status.data?.enabled === true };
}

/** Where the thread's stack runs: the path web's panel resolves, so every client acts on one stack. */
export function useThreadAppStackTarget(threadRef: ScopedThreadRef) {
  const shell = useAtomValue(environmentThreadShells.quietThreadShellAtom(threadRef));
  const detailWorktreePath = useAtomValue(environmentThreadDetails.worktreePathAtom(threadRef));
  const project = useAtomValue(projectAtomOrNone(threadRef.environmentId, shell?.projectId));
  const worktreePath = detailWorktreePath ?? shell?.worktreePath ?? null;
  const workspaceRoot = project?.workspaceRoot || null;
  return {
    branch: shell?.branch ?? null,
    worktreePath,
    workspaceRoot,
    path: resolveCurrentStackPath({
      activeThreadWorktreePath: worktreePath,
      workspaceRoot,
      gitCwd: null,
    }),
  };
}

export interface ThreadAppStackSummary {
  readonly enabled: boolean;
  readonly status: AppStackStatus | null;
  readonly showChip: boolean;
}

const NO_SUMMARY: ThreadAppStackSummary = { enabled: false, status: null, showChip: false };
const sameSummary = (left: ThreadAppStackSummary, right: ThreadAppStackSummary) =>
  left.enabled === right.enabled &&
  left.status === right.status &&
  left.showChip === right.showChip;

/**
 * What a thread's entry points show: nothing until the environment reports App Stacks as on. A
 * poll that changes none of it does not re-render the thread.
 */
export function useThreadAppStackSummary(
  threadRef: ScopedThreadRef,
  offered = true,
): ThreadAppStackSummary {
  const { environmentId } = threadRef;
  const { path } = useThreadAppStackTarget(threadRef);
  const atoms = useMemo(() => {
    const status = appStackEnvironment.status({ environmentId, input: {} });
    const lookup =
      path === null
        ? null
        : appStackEnvironment.byWorktree({ environmentId, input: { worktreePath: path } });
    const summary = Atom.make((get): ThreadAppStackSummary => {
      if (!offered) return NO_SUMMARY;
      const backend = AsyncResult.getOrElse(get(status), () => null);
      if (backend?.enabled !== true) return NO_SUMMARY;
      const stack =
        lookup === null ? null : (AsyncResult.getOrElse(get(lookup), () => null)?.stack ?? null);
      return {
        enabled: true,
        status: stack?.status ?? null,
        showChip: showThreadAppStackChip(stack),
      };
    }).pipe(Atom.withEquality(sameSummary));
    return { status, lookup, summary };
  }, [environmentId, offered, path]);
  const summary = useAtomValue(atoms.summary);
  useAppStackRefresh(
    () => {
      if (!offered) return;
      appAtomRegistry.refresh(atoms.status);
      if (summary.enabled && atoms.lookup !== null) appAtomRegistry.refresh(atoms.lookup);
    },
    summary.status !== null && isTransitioningAppStackStatus(summary.status),
  );
  return summary;
}

/** The bundle plan of a New Stack draft, and what starting that draft sends. */
export function useAppStackStart(input: {
  readonly environmentId: EnvironmentId;
  readonly draft: AppStackStartDraft | null;
  readonly branch: string | null;
  readonly enabled: boolean;
}) {
  const { draft, branch } = input;
  const path = draft?.worktreePath ?? "";
  const [settledPath, setSettledPath] = useState(path);
  // Waits for typing to stop, so the controller is not asked for every prefix of a path.
  useEffect(() => {
    if (settledPath === path) return;
    const timer = setTimeout(() => setSettledPath(path), PATH_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [path, settledPath]);
  const worktreePath = normalizeStackWorktreePath(settledPath);
  // A worktree without a platform contract has no plan; its stack then starts alone.
  const plan = useAppStackQuery(
    input.enabled && draft !== null && worktreePath !== ""
      ? appStackEnvironment.bundlePlan({
          environmentId: input.environmentId,
          input: { worktreePath, gitBranch: branch, variant: draft.variant },
        })
      : null,
  );
  const settled = settledPath === path;
  const data = settled ? plan.data : null;
  return {
    plan: data,
    planLoading: !settled || plan.loading,
    refreshPlan: plan.refresh,
    start: draft === null ? null : resolveAppStackStart(draft, data, branch),
  };
}
