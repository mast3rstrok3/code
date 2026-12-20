import { StackActions, useNavigation } from "@react-navigation/native";
import { displayStackName } from "@t3tools/client-runtime/app-stack-logs";
import {
  appStackBulkDeleteCopy,
  appStackBulkDeleteFailureMessage,
  deleteAppStacks,
  appStackProtectionAction,
  autoCreateNotice,
  createdWorktreesNotice,
  type AutoCreateNotice,
} from "@t3tools/client-runtime/app-stack-panel";
import { appStackLifecycle } from "@t3tools/client-runtime/app-stack-presentation";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthEnvironmentMaintainScope,
  type AppStack,
  type AppStackAutoCreateInput,
  type AppStackCreateBundleWorktreesInput,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts";
import { appStackDisplayName } from "@t3tools/shared/appStack";
import { msg, useGT, useMessages } from "gt-react-native";
import { useState } from "react";

import * as Dialog from "../../components/ui/Dialog";
import type { MessageResolver } from "../../i18n/messages";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { appStackEnvironment } from "../../state/appStacks";
import { previewEnvironment } from "../../state/preview";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useThreadSelection } from "../../state/use-thread-selection";
import { appStackVariant } from "./appStackPresentation";

export type AppStackPendingAction = "start" | "stop" | "restart" | "delete" | "protect";

/** The pending keys of the actions that have no stack yet. */
export const NEW_STACK_KEY = "new-stack";
export const CREATE_WORKTREES_KEY = "create-worktrees";

export type AppStackNotice = Pick<AutoCreateNotice, "message" | "url">;

const MANAGE_DENIED = msg("This connection cannot manage App Stacks.");

function failureMessage(
  result: AtomCommandResult<unknown, unknown>,
  resolve: MessageResolver,
): string | null {
  if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return null;
  const error = squashAtomCommandFailure(result);
  return error instanceof Error && error.message.trim().length > 0
    ? error.message
    : resolve(msg("The App Stack action failed."));
}

/**
 * Lifecycle commands for one environment's App Stacks. Every mutation needs
 * the maintain scope; a connection without it sees the controls disabled
 * rather than a server rejection.
 */
export function useAppStackActions(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly initialNotice?: AppStackNotice | null;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const { selectedThread, selectedEnvironmentRuntime } = useThreadSelection();
  const branch = selectedThread?.branch ?? null;
  const serverBrowser =
    selectedEnvironmentRuntime?.serverConfig?.environment.capabilities.serverBrowser === true;
  const canManage = useEnvironmentScope(input.environmentId, AuthEnvironmentMaintainScope);
  const [pending, setPending] = useState<ReadonlyMap<string, AppStackPendingAction>>(
    () => new Map(),
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AppStackNotice | null>(input.initialNotice ?? null);
  const autoCreate = useAtomCommand(appStackEnvironment.autoCreate, { reportFailure: false });
  const createBundleWorktrees = useAtomCommand(appStackEnvironment.createBundleWorktrees, {
    reportFailure: false,
  });
  const stop = useAtomCommand(appStackEnvironment.stop, { reportFailure: false });
  const restart = useAtomCommand(appStackEnvironment.restart, { reportFailure: false });
  const setProtected = useAtomCommand(appStackEnvironment.setProtected, { reportFailure: false });
  const deleteStack = useAtomCommand(appStackEnvironment.delete, { reportFailure: false });
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });

  const mark = (key: string, action: AppStackPendingAction | null) =>
    setPending((current) => {
      const next = new Map(current);
      if (action === null) next.delete(key);
      else next.set(key, action);
      return next;
    });

  const run = async <A, E>(
    key: string,
    action: AppStackPendingAction,
    execute: () => Promise<AtomCommandResult<A, E>>,
  ): Promise<AtomCommandResult<A, E> | null> => {
    if (!canManage) {
      setError(m(MANAGE_DENIED));
      return null;
    }
    mark(key, action);
    setError(null);
    // Atom commands settle instead of throwing; finally() still clears the
    // pending mark if one ever rejects.
    const result = await execute().finally(() => mark(key, null));
    const message = failureMessage(result, m);
    if (message !== null) setError(message);
    if (result._tag === "Success") input.onChanged();
    return result;
  };

  const runCreate = async (key: string, create: AppStackAutoCreateInput) => {
    setNotice(null);
    const result = await run(key, "start", () =>
      autoCreate({ environmentId: input.environmentId, input: create }),
    );
    if (result?._tag !== "Success") return null;
    const created = { stack: result.value.stack, notice: autoCreateNotice(result.value, m) };
    setNotice(created.notice);
    return created;
  };

  /** Null when nothing started; a reserved branch answers with a notice and no stack. */
  const startNew = (create: AppStackAutoCreateInput) => runCreate(NEW_STACK_KEY, create);

  const createWorktrees = async (worktrees: AppStackCreateBundleWorktreesInput) => {
    setNotice(null);
    const result = await run(CREATE_WORKTREES_KEY, "start", () =>
      createBundleWorktrees({ environmentId: input.environmentId, input: worktrees }),
    );
    if (result?._tag !== "Success") return;
    const paths = result.value.createdWorktrees.map((worktree) => worktree.worktreePath);
    setNotice(createdWorktreesNotice(paths, m));
  };

  const start = async (stack: AppStack) => {
    if (appStackLifecycle(stack).start === "restart") {
      await run(stack.id, "start", () =>
        restart({ environmentId: input.environmentId, input: { stackId: stack.id } }),
      );
      return;
    }
    await runCreate(stack.id, {
      worktreePath: stack.worktreePath,
      displayName: stack.displayName ?? appStackDisplayName(stack.worktreePath, branch),
      gitBranch: stack.branchName ?? branch,
      namespace: stack.namespace ?? null,
      variant: appStackVariant(stack),
    });
  };

  const confirmStop = (stack: AppStack) =>
    Dialog.confirm({
      title: gt`Stop ${{ stackName: displayStackName(stack) }}?`,
      message: gt`Its services shut down until you start the stack again.`,
      confirmText: gt({ context: "verb, stops an App Stack" })`Stop`,
      destructive: true,
      onConfirm: () =>
        void run(stack.id, "stop", () =>
          stop({ environmentId: input.environmentId, input: { stackId: stack.id } }),
        ),
    });

  const restartStack = (stack: AppStack) =>
    void run(stack.id, "restart", () =>
      restart({ environmentId: input.environmentId, input: { stackId: stack.id } }),
    );

  const toggleProtection = (stack: AppStack) =>
    void run(stack.id, "protect", () =>
      setProtected({
        environmentId: input.environmentId,
        input: { stackId: stack.id, protected: appStackProtectionAction(stack).nextProtected },
      }),
    );

  const executeDelete = async (stack: AppStack): Promise<string | null> => {
    mark(stack.id, "delete");
    const result = await deleteStack({
      environmentId: input.environmentId,
      input: { stackId: stack.id },
    }).finally(() => mark(stack.id, null));
    if (result._tag === "Success") return null;
    return failureMessage(result, m) ?? gt`The delete action was interrupted.`;
  };

  const confirmDelete = (stack: AppStack, onDeleted?: () => void) => {
    if (!canManage) {
      setError(m(MANAGE_DENIED));
      return;
    }
    Dialog.confirm({
      title: gt`Delete ${{ stackName: displayStackName(stack) }}?`,
      message: gt`This removes its Kubernetes namespace.`,
      confirmText: gt({ context: "verb, deletes an App Stack" })`Delete`,
      destructive: true,
      onConfirm: () => {
        setError(null);
        void executeDelete(stack).then((message) => {
          setError(message);
          input.onChanged();
          if (message === null) onDeleted?.();
        });
      },
    });
  };

  /** Resolves with the ids that failed, so the list keeps them selected. */
  const confirmBulkDelete = (
    stacks: ReadonlyArray<AppStack>,
    onDone: (failed: Set<string>) => void,
  ) => {
    if (stacks.length === 0) return;
    if (!canManage) {
      setError(m(MANAGE_DENIED));
      return;
    }
    Dialog.confirm({
      ...appStackBulkDeleteCopy(stacks.length, m),
      confirmText: gt({ context: "verb, deletes an App Stack" })`Delete`,
      destructive: true,
      onConfirm: () => {
        setError(null);
        void deleteAppStacks(stacks, executeDelete).then((failures) => {
          setError(appStackBulkDeleteFailureMessage(failures, stacks.length, m));
          input.onChanged();
          onDone(new Set(failures.map(({ stack }) => stack.id)));
        });
      },
    });
  };

  const openExternal = async (url: string) => {
    if (await tryOpenExternalUrl(url, "app-stack")) return;
    Dialog.alert(gt`Unable to open preview`, gt`The preview URL could not be opened.`);
  };

  /**
   * Opens a stack URL in the thread's server browser when the environment has
   * one, so the preview runs next to the agent; otherwise in the system browser.
   */
  const openUrl = async (url: string) => {
    if (serverBrowser) {
      const result = await openPreview({
        environmentId: input.environmentId,
        input: { threadId: input.threadId, url, runtime: "server" },
      });
      if (result._tag === "Success") {
        navigation.dispatch(
          StackActions.replace("ThreadBrowserPreview", {
            environmentId: input.environmentId,
            threadId: input.threadId,
            tabId: result.value.tabId,
          }),
        );
        return;
      }
    }
    await openExternal(url);
  };

  return {
    canManage,
    manageHint: canManage ? undefined : m(MANAGE_DENIED),
    pending,
    error,
    notice,
    dismissError: () => setError(null),
    dismissNotice: () => setNotice(null),
    startNew,
    createWorktrees,
    start,
    confirmStop,
    restart: restartStack,
    toggleProtection,
    confirmDelete,
    confirmBulkDelete,
    openUrl,
    openExternal,
  };
}

export type AppStackActions = ReturnType<typeof useAppStackActions>;
