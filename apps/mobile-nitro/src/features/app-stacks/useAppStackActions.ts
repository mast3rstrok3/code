import { displayStackName } from "@t3tools/client-runtime/app-stack-logs";
import {
  appStackBulkDeleteCopy,
  appStackBulkDeleteFailureMessage,
  appStackProtectionAction,
  autoCreateNotice,
  type AutoCreateNotice,
  createdWorktreesNotice,
  deleteAppStacks,
} from "@t3tools/client-runtime/app-stack-panel";
import { appStackLifecycle } from "@t3tools/client-runtime/app-stack-presentation";
import { type AtomCommandResult, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  type AppStack,
  type AppStackAutoCreateInput,
  type AppStackAutoCreateResult,
  type AppStackCreateBundleWorktreesInput,
  AuthEnvironmentMaintainScope,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { appStackDisplayName, appStackVariantForComposePath } from "@t3tools/shared/appStack";
import { msg } from "gt-i18n";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import { useState } from "react";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import { t3Platform } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import { appStackEnvironment } from "../../state/appStacks.ts";
import { commandError } from "../../state/forge.ts";
import { previewEnvironment, useServerBrowserEnabled } from "../../state/preview.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { useEnvironmentScope, useEnvironmentScopeDenied } from "../../state/server.ts";
import { alert, confirmAlert } from "../../ui/uikit.ts";

export type AppStackPendingAction =
  | "start"
  | "stop"
  | "restart"
  | "delete"
  | "protect"
  | "worktrees";

/** The pending key of a worktree that has no stack yet. */
export const appStackCreateKey = (worktreePath: string) => `create:${worktreePath}`;

async function openExternalPreview(url: string): Promise<void> {
  if (await t3Platform().openURL(url)) return;
  alert(mNow(msg("Unable to open preview")), mNow(msg("The preview URL could not be opened.")));
}

/**
 * Lifecycle commands for one environment's App Stacks. Each needs the maintain scope: without it
 * the controls are disabled and `deniedReason` says why.
 */
export function useAppStackActions(input: {
  readonly threadRef: ScopedThreadRef;
  readonly branch: string | null;
  readonly onChanged: () => void;
}) {
  const { environmentId, threadId } = input.threadRef;
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const canManage = useEnvironmentScope(environmentId, AuthEnvironmentMaintainScope);
  const denied = useEnvironmentScopeDenied(environmentId, AuthEnvironmentMaintainScope);
  const serverBrowser = useServerBrowserEnabled(environmentId);
  const [pending, setPending] = useState<ReadonlyMap<string, AppStackPendingAction>>(
    () => new Map(),
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AutoCreateNotice | null>(null);

  const mark = (key: string, action: AppStackPendingAction | null) =>
    setPending((current) => {
      const next = new Map(current);
      if (action === null) next.delete(key);
      else next.set(key, action);
      return next;
    });

  const execute = async <A>(
    key: string,
    action: AppStackPendingAction,
    command: () => Promise<AtomCommandResult<A, unknown>>,
  ): Promise<{ readonly value: A | null; readonly error: string | null }> => {
    mark(key, action);
    const result = await command();
    mark(key, null);
    return {
      value: result._tag === "Success" ? result.value : null,
      error: commandError(result),
    };
  };

  const run = async <A>(
    key: string,
    action: AppStackPendingAction,
    command: () => Promise<AtomCommandResult<A, unknown>>,
  ): Promise<A | null> => {
    if (!canManage) return null;
    setError(null);
    setNotice(null);
    const outcome = await execute(key, action, command);
    setError(outcome.error);
    input.onChanged();
    return outcome.value;
  };

  const restart = (stack: AppStack, action: "start" | "restart" = "restart") =>
    run(stack.id, action, () =>
      runAtomCommand(
        appAtomRegistry,
        appStackEnvironment.restart,
        { environmentId, input: { stackId: stack.id } },
        { reportFailure: false },
      ),
    );

  const autoCreate = (
    key: string,
    create: AppStackAutoCreateInput,
  ): Promise<AppStackAutoCreateResult | null> =>
    run(key, "start", () =>
      runAtomCommand(
        appAtomRegistry,
        appStackEnvironment.autoCreate,
        { environmentId, input: create },
        { reportFailure: false },
      ),
    );

  /** Starts a stack for a worktree that has none. */
  const create = async (start: AppStackAutoCreateInput) => {
    const result = await autoCreate(appStackCreateKey(start.worktreePath), start);
    if (result !== null) setNotice(autoCreateNotice(result, mNow));
    return result;
  };

  const start = async (stack: AppStack) => {
    if (appStackLifecycle(stack).start === "restart") {
      await restart(stack, "start");
      return;
    }
    const result = await autoCreate(stack.id, {
      worktreePath: stack.worktreePath,
      displayName: stack.displayName ?? appStackDisplayName(stack.worktreePath, input.branch),
      gitBranch: stack.branchName ?? input.branch,
      namespace: stack.namespace ?? null,
      variant: stack.variant ?? appStackVariantForComposePath(stack.composePath),
    });
    if (result !== null) setNotice(autoCreateNotice(result, mNow));
  };

  const createWorktrees = async (worktrees: AppStackCreateBundleWorktreesInput) => {
    const result = await run(appStackCreateKey(worktrees.worktreePath), "worktrees", () =>
      runAtomCommand(
        appAtomRegistry,
        appStackEnvironment.createBundleWorktrees,
        { environmentId, input: worktrees },
        { reportFailure: false },
      ),
    );
    if (result === null) return;
    setNotice(
      createdWorktreesNotice(
        result.createdWorktrees.map((created) => created.worktreePath),
        mNow,
      ),
    );
  };

  const confirmStop = async (stack: AppStack) => {
    const confirmed = await confirmAlert({
      title: mNow(msg`Stop ${{ stack: displayStackName(stack) }}?`),
      message: mNow(msg("Its services shut down until you start the stack again.")),
      confirmTitle: mNow(msg({ context: "verb, stops an App Stack" })`Stop`),
      destructive: true,
    });
    if (!confirmed) return;
    await run(stack.id, "stop", () =>
      runAtomCommand(
        appAtomRegistry,
        appStackEnvironment.stop,
        { environmentId, input: { stackId: stack.id } },
        { reportFailure: false },
      ),
    );
  };

  const toggleProtection = (stack: AppStack) =>
    run(stack.id, "protect", () =>
      runAtomCommand(
        appAtomRegistry,
        appStackEnvironment.setProtected,
        {
          environmentId,
          input: { stackId: stack.id, protected: appStackProtectionAction(stack).nextProtected },
        },
        { reportFailure: false },
      ),
    );

  const executeDelete = async (stack: AppStack): Promise<string | null> =>
    (
      await execute(stack.id, "delete", () =>
        runAtomCommand(
          appAtomRegistry,
          appStackEnvironment.delete,
          { environmentId, input: { stackId: stack.id } },
          { reportFailure: false },
        ),
      )
    ).error;

  const confirmDelete = async (stack: AppStack, onDeleted: () => void) => {
    const confirmed = await confirmAlert({
      title: mNow(msg`Delete ${{ stack: displayStackName(stack) }}?`),
      message: mNow(msg("This removes its Kubernetes namespace.")),
      confirmTitle: mNow(msg("Delete")),
      destructive: true,
    });
    if (!confirmed || !canManage) return;
    setError(null);
    setNotice(null);
    const failure = await executeDelete(stack);
    setError(failure);
    input.onChanged();
    if (failure === null) onDeleted();
  };

  /** `onDone` gets the ids that failed, so the list keeps them selected. */
  const confirmBulkDelete = async (
    stacks: ReadonlyArray<AppStack>,
    onDone: (failed: ReadonlySet<string>) => void,
  ) => {
    const copy = appStackBulkDeleteCopy(stacks.length, mNow);
    const confirmed = await confirmAlert({
      ...copy,
      confirmTitle: mNow(msg("Delete")),
      destructive: true,
    });
    if (!confirmed || !canManage) return;
    setError(null);
    const failures = await deleteAppStacks(stacks, executeDelete);
    setError(appStackBulkDeleteFailureMessage(failures, stacks.length, mNow));
    input.onChanged();
    onDone(new Set(failures.map(({ stack }) => stack.id)));
  };

  /**
   * Opens a stack URL in the thread's server browser when the environment has one, so the preview
   * runs beside the agent; otherwise in the system browser.
   */
  const openUrl = async (url: string) => {
    if (serverBrowser) {
      const result = await runAtomCommand(
        appAtomRegistry,
        previewEnvironment.open,
        { environmentId, input: { threadId, url, runtime: "server" } },
        { reportFailure: false },
      );
      if (result._tag === "Success") {
        navigation.replace("ThreadBrowserPreview", {
          environmentId,
          threadId,
          tabId: result.value.tabId,
        });
        return;
      }
    }
    await openExternalPreview(url);
  };

  return {
    canManage,
    deniedReason: denied ? m(msg("This connection cannot manage App Stacks.")) : null,
    pending,
    error,
    notice,
    dismissError: () => setError(null),
    dismissNotice: () => setNotice(null),
    create,
    start,
    restart,
    createWorktrees,
    confirmStop,
    toggleProtection,
    confirmDelete,
    confirmBulkDelete,
    openUrl,
    openExternal: openExternalPreview,
  };
}

export type AppStackActions = ReturnType<typeof useAppStackActions>;
