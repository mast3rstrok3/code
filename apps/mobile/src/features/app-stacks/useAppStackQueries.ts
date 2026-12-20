import {
  normalizeStackWorktreePath,
  resolveCurrentStackPath,
} from "@t3tools/client-runtime/app-stack-logs";
import { useIsFocused } from "@react-navigation/native";
import {
  isTransitioningAppStackStatus,
  orderAppStacksForPanel,
  shouldPollAppStacks,
} from "@t3tools/client-runtime/app-stack-panel";
import type { AppStackVariant, EnvironmentId } from "@t3tools/contracts";
import { useCallback, useEffect } from "react";
import { AppState } from "react-native";

import { appStackEnvironment } from "../../state/appStacks";
import { useEnvironmentQuery } from "../../state/query";
import { useThreadSelection } from "../../state/use-thread-selection";

const TRANSITION_POLL_INTERVAL_MS = 2_500;

/**
 * Refreshes when the app returns to the foreground, and polls only while a
 * stack is transitioning. An idle stack is never polled.
 */
export function useAppStackRefresh(refresh: () => void, poll: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to AppState to refresh on return to the foreground
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => subscription.remove();
  }, [refresh]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the environment on a timer while a stack changes state
  useEffect(() => {
    if (!poll) return;
    const interval = setInterval(() => {
      if (AppState.currentState === "active") refresh();
    }, TRANSITION_POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [poll, refresh]);
}

/** The path the web panel resolves for a thread, so both clients act on the same stack. */
export function threadAppStackPath(input: {
  readonly worktreePath: string | null | undefined;
  readonly workspaceRoot: string | null | undefined;
}): string | null {
  return resolveCurrentStackPath({
    activeThreadWorktreePath: input.worktreePath,
    workspaceRoot: input.workspaceRoot,
    gitCwd: null,
  });
}

export function useAppStackBackend(environmentId: EnvironmentId | null) {
  const status = useEnvironmentQuery(
    environmentId === null ? null : appStackEnvironment.status({ environmentId, input: {} }),
  );
  return { ...status, enabled: status.data?.enabled === true };
}

export function useAppStackForWorktree(input: {
  readonly environmentId: EnvironmentId | null;
  readonly worktreePath: string | null;
  readonly enabled: boolean;
}) {
  return useEnvironmentQuery(
    input.enabled && input.environmentId !== null && input.worktreePath !== null
      ? appStackEnvironment.byWorktree({
          environmentId: input.environmentId,
          input: { worktreePath: input.worktreePath },
        })
      : null,
  );
}

/**
 * The apps a worktree can bundle. It fails for a worktree whose contract names
 * no platform app, and on controllers without bundles; that stack starts alone.
 */
export function useAppStackBundlePlan(input: {
  readonly environmentId: EnvironmentId;
  readonly worktreePath: string | null;
  readonly branch: string | null;
  readonly variant: AppStackVariant;
  readonly enabled: boolean;
}) {
  const active = input.enabled && input.worktreePath !== null;
  const plan = useEnvironmentQuery(
    input.enabled && input.worktreePath !== null
      ? appStackEnvironment.bundlePlan({
          environmentId: input.environmentId,
          input: {
            worktreePath: input.worktreePath,
            gitBranch: input.branch,
            variant: input.variant,
          },
        })
      : null,
  );
  return {
    data: plan.data,
    isLoading: active && plan.data === null && plan.error === null,
    refresh: plan.refresh,
  };
}

/**
 * The thread's stack for the floating chip and the Git sheet row. Both stay
 * hidden until the environment reports App Stacks as enabled.
 */
export function useThreadAppStack(input: {
  readonly environmentId: EnvironmentId | null;
  readonly worktreePath: string | null;
}) {
  const backend = useAppStackBackend(input.environmentId);
  const lookup = useAppStackForWorktree({ ...input, enabled: backend.enabled });
  const stack = lookup.data?.stack ?? null;
  const refreshBackend = backend.refresh;
  const refreshLookup = lookup.refresh;
  const refresh = useCallback(() => {
    refreshBackend();
    refreshLookup();
  }, [refreshBackend, refreshLookup]);
  useAppStackRefresh(refresh, stack !== null && isTransitioningAppStackStatus(stack.status));
  return { enabled: backend.enabled, stack, lookup };
}

/**
 * Every stack the App Stack sheets show for a route's thread. The sheets stack
 * on each other, so they share these queries and a change made in one reaches
 * the sheets beneath it and the thread's chip.
 */
export function useAppStacks(environmentId: EnvironmentId) {
  const { selectedThread, selectedThreadProject } = useThreadSelection();
  const threadPath = threadAppStackPath({
    worktreePath: selectedThread?.worktreePath,
    workspaceRoot: selectedThreadProject?.workspaceRoot,
  });
  const backend = useAppStackBackend(environmentId);
  const lookup = useAppStackForWorktree({
    environmentId,
    worktreePath: threadPath,
    enabled: backend.enabled,
  });
  const list = useEnvironmentQuery(
    backend.enabled ? appStackEnvironment.list({ environmentId, input: {} }) : null,
  );
  const devStack = lookup.data?.stack ?? null;
  const stacks = orderAppStacksForPanel({
    currentStack: devStack,
    listedStacks: list.data?.stacks ?? [],
    currentWorktreePath: threadPath ?? "",
  });
  // The lookup answers for the dev variant; a prod stack of the worktree only comes from the list.
  const threadStacks = stacks.filter(
    (stack) =>
      stack.id === devStack?.id || normalizeStackWorktreePath(stack.worktreePath) === threadPath,
  );
  const refreshBackend = backend.refresh;
  const refreshLookup = lookup.refresh;
  const refreshList = list.refresh;
  const refresh = useCallback(() => {
    refreshBackend();
    refreshLookup();
    refreshList();
  }, [refreshBackend, refreshList, refreshLookup]);
  // Stacked sheets share the queries, so only the top one polls them.
  const focused = useIsFocused();
  useAppStackRefresh(refresh, focused && shouldPollAppStacks(devStack, stacks));
  return {
    threadPath,
    backend,
    lookup,
    list,
    stacks,
    threadStack: devStack ?? threadStacks[0] ?? null,
    threadStacks,
    refresh,
  };
}
