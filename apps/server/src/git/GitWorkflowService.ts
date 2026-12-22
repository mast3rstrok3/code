import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";

import {
  GitManagerError,
  GitCommandError,
  type VcsSwitchRefInput,
  type VcsSwitchRefResult,
  type VcsCreateRefInput,
  type VcsCreateRefResult,
  type VcsCreateWorktreeInput,
  type VcsCreateWorktreeResult,
  type VcsListRefsInput,
  type VcsListRefsResult,
  type GitManagerServiceError,
  type VcsError,
  type GitPreparePullRequestThreadInput,
  type GitPreparePullRequestThreadResult,
  type GitPullRequestRefInput,
  type VcsPullResult,
  type GitResolvePullRequestResult,
  type GitRunStackedActionInput,
  type GitRunStackedActionResult,
  type VcsStatusInput,
  type VcsStatusLocalResult,
  type VcsStatusRemoteResult,
  type VcsStatusResult,
  type ChangeRequest,
  type ThreadId,
  SourceControlProviderKind,
} from "@t3tools/contracts";
import * as Option from "effect/Option";

import { trimAsciiWhitespace } from "@t3tools/contracts";
import * as GitManager from "./GitManager.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import { withGitActionLease, withGitCheckoutLease } from "../workspace/workspaceLease.ts";

export interface GitMergeRefInput {
  readonly cwd: string;
  readonly refName: string;
}

export type GitMergeRefResult =
  | { readonly status: "already-integrated" }
  | { readonly status: "merged" }
  | { readonly status: "conflicted"; readonly conflictedFiles: ReadonlyArray<string> };

export interface GitWorkflowCheckoutOptions {
  /** Runs inside the checkout lease before changing HEAD. */
  readonly beforeCheckout?: Effect.Effect<void, GitCommandError>;
}

export class GitWorkflowService extends Context.Service<
  GitWorkflowService,
  {
    readonly repositoryRoot: (cwd: string) => Effect.Effect<string | null, GitManagerServiceError>;
    readonly hasCommit: (input: {
      readonly cwd: string;
      readonly refName: string;
    }) => Effect.Effect<boolean, GitCommandError>;
    readonly hasRefNamed: (input: {
      readonly cwd: string;
      readonly refName: string;
    }) => Effect.Effect<boolean, GitCommandError>;
    readonly status: (
      input: VcsStatusInput,
    ) => Effect.Effect<VcsStatusResult, GitManagerServiceError>;
    readonly localStatus: (
      input: VcsStatusInput,
      options?: GitManager.GitLocalStatusOptions,
    ) => Effect.Effect<VcsStatusLocalResult, GitManagerServiceError>;
    readonly currentBranch: (cwd: string) => Effect.Effect<string | null, GitManagerServiceError>;
    readonly upstreamDivergence: (cwd: string) => Effect.Effect<
      {
        readonly refName: string;
        readonly aheadCount: number;
        readonly behindCount: number;
        readonly details: GitVcsDriver.GitRemoteStatusDetails;
      } | null,
      GitManagerServiceError
    >;
    readonly remoteStatus: (
      input: VcsStatusInput,
      options?: GitManager.GitRemoteStatusOptions,
    ) => Effect.Effect<VcsStatusRemoteResult | null, GitManagerServiceError>;
    readonly invalidateLocalStatus: (cwd: string) => Effect.Effect<void, never>;
    readonly invalidateRemoteStatus: (cwd: string) => Effect.Effect<void, never>;
    readonly readStatusRefreshRefs: GitVcsDriver.GitVcsDriver["Service"]["readStatusRefreshRefs"];
    readonly readStatusPoll: GitVcsDriver.GitVcsDriver["Service"]["readStatusPoll"];
    readonly readRefSnapshot: GitVcsDriver.GitVcsDriver["Service"]["readRefSnapshot"];
    readonly invalidateStatus: (cwd: string) => Effect.Effect<void, never>;
    /** The checkout's own HEAD file, inside a linked worktree's admin directory when there is one. */
    readonly headPath: (cwd: string) => Effect.Effect<string | null, never>;
    readonly pullCurrentBranch: (cwd: string) => Effect.Effect<VcsPullResult, GitCommandError>;
    readonly autoPullDefaultBranch: (
      cwd: string,
      expectedBranch: string,
    ) => Effect.Effect<
      VcsPullResult | "checkout-changed" | "not-on-default-branch" | "working-tree-changes",
      GitCommandError
    >;
    readonly runStackedAction: (
      input: GitRunStackedActionInput,
      options?: GitManager.GitRunStackedActionOptions,
    ) => Effect.Effect<GitRunStackedActionResult, GitManagerServiceError>;
    readonly resolvePullRequest: (
      input: GitPullRequestRefInput,
    ) => Effect.Effect<GitResolvePullRequestResult, GitManagerServiceError>;
    readonly preparePullRequestThread: (
      input: GitPreparePullRequestThreadInput,
      options?: GitWorkflowCheckoutOptions,
    ) => Effect.Effect<GitPreparePullRequestThreadResult, GitManagerServiceError>;
    readonly readBranchBase: (
      cwd: string,
      branch: string,
    ) => Effect.Effect<string | null, GitManagerServiceError>;
    readonly listRefs: (
      input: VcsListRefsInput,
    ) => Effect.Effect<VcsListRefsResult, GitCommandError>;
    readonly createWorktree: (
      input: VcsCreateWorktreeInput,
      options?: GitVcsDriver.CreateWorktreeOptions,
    ) => Effect.Effect<VcsCreateWorktreeResult, GitCommandError>;
    /**
     * Narrow on purpose: recovery commits work an agent left behind when its session died, so a
     * review reads history instead of a dirty tree stopping the run. `commitSha` is null when the
     * worktree was already clean or held an unfinished merge or conflict, which stays for a human.
     */
    readonly commitWorktree: (input: {
      readonly cwd: string;
      readonly message: string;
    }) => Effect.Effect<{ readonly commitSha: string | null }, GitCommandError>;
    readonly updateWorktreeSubmodules: (input: {
      readonly cwd: string;
      readonly worktreePath: string;
    }) => Effect.Effect<void, GitCommandError>;
    readonly listLocalBranchNames: (cwd: string) => Effect.Effect<string[], GitCommandError>;
    readonly fetchRemote: (input: {
      readonly cwd: string;
      readonly remoteName: string;
      readonly refName?: string;
    }) => Effect.Effect<void, GitCommandError>;
    readonly remoteExists: (input: {
      readonly cwd: string;
      readonly remoteName: string;
    }) => Effect.Effect<boolean, GitCommandError>;
    readonly remoteBranchExists: (input: {
      readonly cwd: string;
      readonly remoteName: string;
      readonly refName: string;
    }) => Effect.Effect<boolean, GitCommandError>;
    readonly resolvePrimaryRemoteName: (cwd: string) => Effect.Effect<string, GitCommandError>;
    readonly resolvePublishedBranchRef: (
      cwd: string,
      branch: string,
    ) => Effect.Effect<string | null, GitCommandError>;
    readonly resolveRemoteTrackingCommit: (input: {
      readonly cwd: string;
      readonly refName: string;
      readonly fallbackRemoteName: string;
    }) => Effect.Effect<
      { readonly commitSha: string; readonly remoteRefName: string },
      GitCommandError
    >;
    readonly resolveCommit: (input: {
      readonly cwd: string;
      readonly ref: string;
    }) => Effect.Effect<{ readonly commitSha: string }, GitCommandError>;
    readonly isAncestor: (input: {
      readonly cwd: string;
      readonly ancestorRef: string;
      readonly descendantRef: string;
    }) => Effect.Effect<boolean, GitCommandError>;
    readonly listChangedFiles: (input: {
      readonly cwd: string;
      readonly baseRef: string;
      readonly headRef: string;
    }) => Effect.Effect<ReadonlyArray<string>, GitCommandError>;
    readonly mergeRef: (
      input: GitMergeRefInput,
    ) => Effect.Effect<GitMergeRefResult, GitCommandError>;
    readonly createOrOpenChangeRequest: (input: {
      readonly cwd: string;
      readonly actionId: string;
      readonly baseRefName: string;
      readonly headRefName: string;
      readonly expectedHeadSha: string;
      readonly threadId?: ThreadId;
      readonly commitMessage?: string;
      readonly pullRequestBodyNote?: string;
    }) => Effect.Effect<ChangeRequest, GitManagerServiceError>;
    readonly resolveWorktreeBaseRemote: GitVcsDriver.GitVcsDriver["Service"]["resolveWorktreeBaseRemote"];
    readonly fetchWorktreeBaseCommit: (input: {
      readonly cwd: string;
      readonly refName: string;
      readonly remote?: GitVcsDriver.GitWorktreeBaseRemote;
    }) => Effect.Effect<
      { readonly commitSha: string; readonly remoteRefName: string } | null,
      GitCommandError
    >;
    readonly resolveDefaultBranchName: (
      cwd: string,
      remoteName: string,
    ) => Effect.Effect<string | null, GitCommandError>;
    readonly removeWorktree: GitVcsDriver.GitVcsDriver["Service"]["removeWorktree"];
    readonly pruneWorktrees: (input: {
      readonly cwd: string;
    }) => Effect.Effect<void, GitCommandError>;
    /**
     * Deletes a local branch with `git branch -d`. Git refuses when the branch
     * is not merged into the HEAD of `cwd` (or its upstream) or is checked out
     * in any worktree.
     */
    readonly deleteMergedBranch: (input: {
      readonly cwd: string;
      readonly branch: string;
    }) => Effect.Effect<void, GitCommandError>;
    readonly deleteLocalBranch: (
      input: GitVcsDriver.GitDeleteLocalBranchInput,
    ) => Effect.Effect<void, GitCommandError>;
    readonly createRef: (
      input: VcsCreateRefInput,
      options?: GitWorkflowCheckoutOptions,
    ) => Effect.Effect<VcsCreateRefResult, GitCommandError>;
    readonly switchRef: (
      input: VcsSwitchRefInput,
      options?: GitWorkflowCheckoutOptions,
    ) => Effect.Effect<VcsSwitchRefResult, GitCommandError>;
    readonly renameBranch: (input: {
      readonly exactName?: boolean;
      readonly cwd: string;
      readonly oldBranch: string;
      readonly newBranch: string;
    }) => Effect.Effect<{ readonly branch: string }, GitManagerServiceError>;
  }
>()("t3/git/GitWorkflowService") {}

function nonRepositoryLocalStatus(): VcsStatusLocalResult {
  return {
    isRepo: false,
    hasPrimaryRemote: false,
    isDefaultRef: false,
    refName: null,
    hasWorkingTreeChanges: false,
    workingTree: {
      files: [],
      insertions: 0,
      deletions: 0,
    },
  };
}

function nonRepositoryStatus(): VcsStatusResult {
  return {
    ...nonRepositoryLocalStatus(),
    hasUpstream: false,
    aheadCount: 0,
    behindCount: 0,
    aheadOfDefaultCount: 0,
    pr: null,
  };
}

function nonRepositoryListRefs(): VcsListRefsResult {
  return {
    refs: [],
    isRepo: false,
    hasPrimaryRemote: false,
    nextCursor: null,
    totalCount: 0,
  };
}

const detectionDetail = (cause: VcsError, fallback: string) =>
  cause._tag === "VcsRepositoryDetectionError" ? cause.detail : fallback;

type GitWorkflowManager = Pick<
  GitManager.GitManager["Service"],
  | "status"
  | "localStatus"
  | "remoteStatus"
  | "invalidateLocalStatus"
  | "invalidateRemoteStatus"
  | "invalidateStatus"
  | "resolvePullRequest"
  | "preparePullRequestThread"
  | "runStackedAction"
  | "createWorktree"
  | "updateWorktreeSubmodules"
>;

const makeWithGitManager = Effect.fn("GitWorkflowService.makeWithGitManager")(function* (
  gitManager: GitWorkflowManager,
) {
  const registry = yield* VcsDriverRegistry.VcsDriverRegistry;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const fileSystem = yield* FileSystem.FileSystem;

  // Nested projects and path aliases must share the checkout's branch-mutation lease.
  const checkoutRoot = (rootPath: string) =>
    fileSystem.realPath(rootPath).pipe(Effect.orElseSucceed(() => rootPath));
  const withCheckoutLease = <A, E, R>(rootPath: string, effect: Effect.Effect<A, E, R>) =>
    checkoutRoot(rootPath).pipe(Effect.flatMap((cwd) => withGitCheckoutLease(cwd, effect)));

  const ensureGit = Effect.fn("GitWorkflowService.ensureGit")(function* (
    operation: string,
    cwd: string,
  ) {
    const handle = yield* registry.resolve({ cwd }).pipe(
      Effect.mapError(
        (cause) =>
          new GitManagerError({
            operation,
            cwd,
            detail: detectionDetail(
              cause,
              "Failed to resolve the VCS driver for this Git workflow.",
            ),
            cause,
          }),
      ),
    );
    return handle;
  });

  const ensureGitCommand = Effect.fn("GitWorkflowService.ensureGitCommand")(function* (
    operation: string,
    cwd: string,
  ) {
    const handle = yield* registry.resolve({ cwd }).pipe(
      Effect.mapError(
        (cause) =>
          new GitCommandError({
            operation,
            command: "vcs-route",
            cwd,
            detail: detectionDetail(
              cause,
              "Failed to resolve the VCS driver for this Git command.",
            ),
            cause,
          }),
      ),
    );
    return handle;
  });

  const withPullCheckoutLease = <A, E>(operation: string, cwd: string, pull: Effect.Effect<A, E>) =>
    ensureGitCommand(operation, cwd).pipe(
      Effect.flatMap(({ repository }) => withCheckoutLease(repository.rootPath, pull)),
    );

  const detectGitRepositoryForStatus = Effect.fn("GitWorkflowService.detectGitRepositoryForStatus")(
    function* (operation: string, cwd: string) {
      const handle = yield* registry.detect({ cwd }).pipe(
        Effect.mapError(
          (cause) =>
            new GitManagerError({
              operation,
              cwd,
              detail: "Failed to detect a VCS repository for this Git workflow.",
              cause,
            }),
        ),
      );
      if (!handle) {
        return false;
      }
      return true;
    },
  );

  const detectGitRepositoryForCommand = Effect.fn(
    "GitWorkflowService.detectGitRepositoryForCommand",
  )(function* (operation: string, cwd: string) {
    const handle = yield* registry.detect({ cwd }).pipe(
      Effect.mapError(
        (cause) =>
          new GitCommandError({
            operation,
            command: "vcs-route",
            cwd,
            detail: "Failed to detect a VCS repository for this Git command.",
            cause,
          }),
      ),
    );
    if (!handle) {
      return false;
    }
    return true;
  });

  const routeGitManager =
    <Input extends { readonly cwd: string }, Output>(
      operation: string,
      run: (input: Input) => Effect.Effect<Output, GitManagerServiceError>,
    ) =>
    (input: Input) =>
      ensureGit(operation, input.cwd).pipe(Effect.andThen(run(input)));

  const mergeRef = Effect.fn("GitWorkflowService.mergeRef")(function* (input: GitMergeRefInput) {
    yield* ensureGitCommand("GitWorkflowService.mergeRef", input.cwd);

    const ancestor = yield* git.execute({
      operation: "GitWorkflowService.mergeRef.isAncestor",
      cwd: input.cwd,
      args: ["merge-base", "--is-ancestor", input.refName, "HEAD"],
      allowNonZeroExit: true,
      maxOutputBytes: 4_096,
    });
    if (ancestor.exitCode === 0) {
      return { status: "already-integrated" as const };
    }
    if (ancestor.exitCode !== 1) {
      return yield* new GitCommandError({
        operation: "GitWorkflowService.mergeRef",
        command: "git merge-base --is-ancestor",
        cwd: input.cwd,
        detail:
          ancestor.stderr.trim() ||
          `Failed to inspect whether '${input.refName}' is already integrated.`,
      });
    }

    const merged = yield* git.execute({
      operation: "GitWorkflowService.mergeRef.merge",
      cwd: input.cwd,
      args: ["merge", "--no-ff", "--no-edit", input.refName],
      allowNonZeroExit: true,
      maxOutputBytes: 64 * 1_024,
      appendTruncationMarker: true,
    });
    yield* gitManager.invalidateStatus(input.cwd);
    if (merged.exitCode === 0) {
      return { status: "merged" as const };
    }

    const unmerged = yield* git.execute({
      operation: "GitWorkflowService.mergeRef.listConflicts",
      cwd: input.cwd,
      args: ["diff", "--name-only", "--diff-filter=U", "-z"],
      maxOutputBytes: 64 * 1_024,
    });
    const conflictedFiles = unmerged.stdout.split("\0").filter((file) => file.length > 0);
    if (conflictedFiles.length > 0) {
      return { status: "conflicted" as const, conflictedFiles };
    }

    yield* git
      .execute({
        operation: "GitWorkflowService.mergeRef.abort",
        cwd: input.cwd,
        args: ["merge", "--abort"],
        allowNonZeroExit: true,
        maxOutputBytes: 4_096,
      })
      .pipe(Effect.ignore);
    yield* gitManager.invalidateStatus(input.cwd);
    return yield* new GitCommandError({
      operation: "GitWorkflowService.mergeRef",
      command: "git merge --no-ff --no-edit",
      cwd: input.cwd,
      detail: merged.stderr.trim() || `Failed to merge '${input.refName}'.`,
    });
  });

  return GitWorkflowService.of({
    repositoryRoot: Effect.fn("GitWorkflowService.repositoryRoot")(function (cwd) {
      return registry.detect({ cwd }).pipe(
        Effect.map((handle) => (handle?.kind === "git" ? handle.repository.rootPath : null)),
        Effect.mapError(
          (cause) =>
            new GitManagerError({
              operation: "GitWorkflowService.repositoryRoot",
              cwd,
              detail: "Failed to detect a VCS repository for this Git workflow.",
              cause,
            }),
        ),
      );
    }),
    hasCommit: Effect.fn("GitWorkflowService.hasCommit")(function (input) {
      return ensureGitCommand("GitWorkflowService.hasCommit", input.cwd).pipe(
        Effect.andThen(
          git.execute({
            operation: "GitWorkflowService.hasCommit",
            cwd: input.cwd,
            args: ["rev-parse", "--verify", `${input.refName}^{commit}`],
            allowNonZeroExit: true,
          }),
        ),
        Effect.map((result) => result.exitCode === 0),
      );
    }),
    hasRefNamed: Effect.fn("GitWorkflowService.hasRefNamed")(function (input) {
      // Pattern characters would widen the ref match.
      return /[*?[\\]/.test(input.refName)
        ? Effect.succeed(false)
        : ensureGitCommand("GitWorkflowService.hasRefNamed", input.cwd).pipe(
            Effect.andThen(
              git.execute({
                operation: "GitWorkflowService.hasRefNamed",
                cwd: input.cwd,
                args: [
                  "for-each-ref",
                  "--count=1",
                  "--format=%(refname)",
                  `refs/**/${input.refName}`,
                ],
              }),
            ),
            Effect.map((result) => result.stdout.trim().length > 0),
          );
    }),
    status: Effect.fn("GitWorkflowService.status")(function (input) {
      return detectGitRepositoryForStatus("GitWorkflowService.status", input.cwd).pipe(
        Effect.flatMap((isGitRepository) =>
          isGitRepository ? gitManager.status(input) : Effect.succeed(nonRepositoryStatus()),
        ),
      );
    }),
    localStatus: Effect.fn("GitWorkflowService.localStatus")(function (input, options) {
      return detectGitRepositoryForStatus("GitWorkflowService.localStatus", input.cwd).pipe(
        Effect.flatMap((isGitRepository) =>
          isGitRepository
            ? gitManager.localStatus(input, options)
            : Effect.succeed(nonRepositoryLocalStatus()),
        ),
      );
    }),
    currentBranch: Effect.fn("GitWorkflowService.currentBranch")(function* (cwd) {
      if (!(yield* detectGitRepositoryForStatus("GitWorkflowService.currentBranch", cwd))) {
        return null;
      }
      const result = yield* git.execute({
        operation: "GitWorkflowService.currentBranch",
        cwd,
        args: ["symbolic-ref", "--quiet", "HEAD"],
        allowNonZeroExit: true,
        timeoutMs: 5_000,
      });
      if (result.exitCode === 0) {
        return trimAsciiWhitespace(result.stdout).replace(/^refs\/heads\//, "") || null;
      }
      if (result.exitCode === 1) return null;
      return yield* new GitCommandError({
        operation: "GitWorkflowService.currentBranch",
        command: "git symbolic-ref",
        cwd,
        argumentCount: 3,
        ...(result.exitCode === null ? {} : { exitCode: result.exitCode }),
        stdoutLength: result.stdout.length,
        stderrLength: result.stderr.length,
        detail: "Failed to read the checked-out branch.",
      });
    }),
    upstreamDivergence: Effect.fn("GitWorkflowService.upstreamDivergence")(function* (cwd) {
      const details = yield* git.statusDetailsRemote(cwd, { refreshUpstream: false });
      return details.hasUpstream && details.branch !== null
        ? {
            refName: details.branch,
            aheadCount: details.aheadCount,
            behindCount: details.behindCount,
            details,
          }
        : null;
    }),
    remoteStatus: Effect.fn("GitWorkflowService.remoteStatus")(function (input, options) {
      return detectGitRepositoryForStatus("GitWorkflowService.remoteStatus", input.cwd).pipe(
        Effect.flatMap((isGitRepository) =>
          isGitRepository ? gitManager.remoteStatus(input, options) : Effect.succeed(null),
        ),
      );
    }),
    invalidateLocalStatus: gitManager.invalidateLocalStatus,
    invalidateRemoteStatus: gitManager.invalidateRemoteStatus,
    readStatusRefreshRefs: git.readStatusRefreshRefs,
    readStatusPoll: git.readStatusPoll,
    readRefSnapshot: git.readRefSnapshot,
    invalidateStatus: gitManager.invalidateStatus,
    headPath: Effect.fn("GitWorkflowService.headPath")(function* (cwd) {
      // Clients keep watching threads whose worktree was removed; spawning there fails noisily.
      if (!(yield* fileSystem.exists(cwd).pipe(Effect.orElseSucceed(() => true)))) return null;
      return yield* git
        .execute({
          operation: "GitWorkflowService.headPath",
          cwd,
          args: ["rev-parse", "--path-format=absolute", "--git-path", "HEAD"],
          allowNonZeroExit: true,
        })
        .pipe(
          Effect.map((result) => (result.exitCode === 0 ? result.stdout.trim() || null : null)),
          Effect.orElseSucceed(() => null),
        );
    }),
    pullCurrentBranch: Effect.fn("GitWorkflowService.pullCurrentBranch")(function (cwd) {
      return withPullCheckoutLease(
        "GitWorkflowService.pullCurrentBranch",
        cwd,
        git.pullCurrentBranch(cwd),
      );
    }),
    autoPullDefaultBranch: Effect.fn("GitWorkflowService.autoPullDefaultBranch")(
      function (cwd, expectedBranch) {
        return withPullCheckoutLease(
          "GitWorkflowService.autoPullDefaultBranch",
          cwd,
          Effect.gen(function* () {
            const local = yield* git.statusDetailsLocal(cwd, {
              includeNumstat: false,
              fullStatCheck: true,
            });
            if (
              !local.isRepo ||
              local.branch !== expectedBranch ||
              !local.hasUpstream ||
              local.aheadCount > 0 ||
              local.behindCount <= 0
            )
              return "checkout-changed" as const;
            if (!local.isDefaultBranch) return "not-on-default-branch" as const;
            if (local.hasWorkingTreeChanges) return "working-tree-changes" as const;
            return yield* git.pullCurrentBranch(cwd);
          }),
        );
      },
    ),
    runStackedAction: Effect.fn("GitWorkflowService.runStackedAction")(function (input, options) {
      return ensureGit("GitWorkflowService.runStackedAction", input.cwd).pipe(
        Effect.flatMap((handle) => checkoutRoot(handle.repository.rootPath)),
        Effect.flatMap((cwd) =>
          withGitActionLease(cwd, (withLocalChanges) =>
            gitManager.runStackedAction(input, { ...options, withLocalChanges }),
          ),
        ),
      );
    }),
    resolvePullRequest: routeGitManager(
      "GitWorkflowService.resolvePullRequest",
      gitManager.resolvePullRequest,
    ),
    preparePullRequestThread: Effect.fn("GitWorkflowService.preparePullRequestThread")(
      function (input, options) {
        return ensureGit("GitWorkflowService.preparePullRequestThread", input.cwd).pipe(
          Effect.flatMap((handle) =>
            input.mode === "local"
              ? withCheckoutLease(
                  handle.repository.rootPath,
                  (options?.beforeCheckout ?? Effect.void).pipe(
                    Effect.andThen(gitManager.preparePullRequestThread(input)),
                  ),
                )
              : gitManager.preparePullRequestThread(input),
          ),
        );
      },
    ),
    readBranchBase: Effect.fn("GitWorkflowService.readBranchBase")(function (cwd, branch) {
      return detectGitRepositoryForCommand("GitWorkflowService.readBranchBase", cwd).pipe(
        Effect.flatMap((isGitRepository) =>
          isGitRepository ? git.readBranchBase(cwd, branch) : Effect.succeed(null),
        ),
      );
    }),
    listRefs: Effect.fn("GitWorkflowService.listRefs")(function (input) {
      return detectGitRepositoryForCommand("GitWorkflowService.listRefs", input.cwd).pipe(
        Effect.flatMap((isGitRepository) =>
          isGitRepository ? git.listRefs(input) : Effect.succeed(nonRepositoryListRefs()),
        ),
      );
    }),
    createWorktree: Effect.fn("GitWorkflowService.createWorktree")(function (input, options) {
      return ensureGitCommand("GitWorkflowService.createWorktree", input.cwd).pipe(
        Effect.andThen(gitManager.createWorktree(input, options)),
      );
    }),
    updateWorktreeSubmodules: Effect.fn("GitWorkflowService.updateWorktreeSubmodules")(
      function (input) {
        return ensureGitCommand("GitWorkflowService.updateWorktreeSubmodules", input.cwd).pipe(
          Effect.andThen(gitManager.updateWorktreeSubmodules(input)),
        );
      },
    ),
    listLocalBranchNames: Effect.fn("GitWorkflowService.listLocalBranchNames")(function (cwd) {
      return ensureGitCommand("GitWorkflowService.listLocalBranchNames", cwd).pipe(
        Effect.andThen(git.listLocalBranchNames(cwd)),
      );
    }),
    commitWorktree: Effect.fn("GitWorkflowService.commitWorktree")(function (input) {
      return ensureGitCommand("GitWorkflowService.commitWorktree", input.cwd).pipe(
        Effect.andThen(git.commitWorktree(input)),
      );
    }),
    fetchRemote: Effect.fn("GitWorkflowService.fetchRemote")(function (input) {
      return ensureGitCommand("GitWorkflowService.fetchRemote", input.cwd).pipe(
        Effect.andThen(git.fetchRemote(input)),
      );
    }),
    remoteExists: Effect.fn("GitWorkflowService.remoteExists")(function (input) {
      return ensureGitCommand("GitWorkflowService.remoteExists", input.cwd).pipe(
        Effect.andThen(git.remoteExists(input)),
      );
    }),
    remoteBranchExists: Effect.fn("GitWorkflowService.remoteBranchExists")(function (input) {
      return ensureGitCommand("GitWorkflowService.remoteBranchExists", input.cwd).pipe(
        Effect.andThen(git.remoteBranchExists(input)),
      );
    }),
    resolvePrimaryRemoteName: Effect.fn("GitWorkflowService.resolvePrimaryRemoteName")(
      function (cwd) {
        return ensureGitCommand("GitWorkflowService.resolvePrimaryRemoteName", cwd).pipe(
          Effect.andThen(git.resolvePrimaryRemoteName(cwd)),
        );
      },
    ),
    resolvePublishedBranchRef: Effect.fn("GitWorkflowService.resolvePublishedBranchRef")(
      function (cwd, branch) {
        return ensureGitCommand("GitWorkflowService.resolvePublishedBranchRef", cwd).pipe(
          Effect.andThen(git.resolvePublishedBranchRef(cwd, branch)),
        );
      },
    ),
    resolveRemoteTrackingCommit: Effect.fn("GitWorkflowService.resolveRemoteTrackingCommit")(
      function (input) {
        return ensureGitCommand("GitWorkflowService.resolveRemoteTrackingCommit", input.cwd).pipe(
          Effect.andThen(git.resolveRemoteTrackingCommit(input)),
        );
      },
    ),
    resolveCommit: Effect.fn("GitWorkflowService.resolveCommit")(function (input) {
      return ensureGitCommand("GitWorkflowService.resolveCommit", input.cwd).pipe(
        Effect.andThen(
          git.execute({
            operation: "GitWorkflowService.resolveCommit",
            cwd: input.cwd,
            args: ["rev-parse", "--verify", `${input.ref}^{commit}`],
            maxOutputBytes: 1024,
          }),
        ),
        Effect.map((result) => ({ commitSha: result.stdout.trim() })),
      );
    }),
    isAncestor: Effect.fn("GitWorkflowService.isAncestor")(function (input) {
      return ensureGitCommand("GitWorkflowService.isAncestor", input.cwd).pipe(
        Effect.andThen(
          git.execute({
            operation: "GitWorkflowService.isAncestor",
            cwd: input.cwd,
            args: ["merge-base", "--is-ancestor", input.ancestorRef, input.descendantRef],
            allowNonZeroExit: true,
            maxOutputBytes: 4_096,
          }),
        ),
        Effect.flatMap((result) => {
          if (result.exitCode === 0) return Effect.succeed(true);
          if (result.exitCode === 1) return Effect.succeed(false);
          return Effect.fail(
            new GitCommandError({
              operation: "GitWorkflowService.isAncestor",
              command: "git merge-base --is-ancestor",
              cwd: input.cwd,
              detail: result.stderr.trim() || "Failed to inspect commit ancestry.",
            }),
          );
        }),
      );
    }),
    listChangedFiles: Effect.fn("GitWorkflowService.listChangedFiles")(function (input) {
      return ensureGitCommand("GitWorkflowService.listChangedFiles", input.cwd).pipe(
        Effect.andThen(
          git.execute({
            operation: "GitWorkflowService.listChangedFiles",
            cwd: input.cwd,
            args: ["diff", "--name-only", "-z", input.baseRef, input.headRef],
            // Match workspace listings so large integrations retain every validation path.
            maxOutputBytes: 16 * 1_024 * 1_024,
          }),
        ),
        Effect.map((result) => result.stdout.split("\0").filter((path) => path.length > 0)),
      );
    }),
    mergeRef,
    createOrOpenChangeRequest: Effect.fn("GitWorkflowService.createOrOpenChangeRequest")(
      function (input) {
        return ensureGit("GitWorkflowService.createOrOpenChangeRequest", input.cwd).pipe(
          Effect.andThen(
            Effect.gen(function* () {
              yield* gitManager.invalidateStatus(input.cwd);
              const [status, head] = yield* Effect.all([
                gitManager.localStatus({ cwd: input.cwd }),
                git.execute({
                  operation: "GitWorkflowService.createOrOpenChangeRequest.resolveHead",
                  cwd: input.cwd,
                  args: ["rev-parse", "--verify", "HEAD^{commit}"],
                  maxOutputBytes: 1_024,
                }),
              ]);
              const headSha = head.stdout.trim();
              if (status.hasWorkingTreeChanges) {
                return yield* new GitManagerError({
                  operation: "GitWorkflowService.createOrOpenChangeRequest",
                  cwd: input.cwd,
                  detail: "Cannot publish a reviewed change request from a dirty worktree.",
                });
              }
              if (!status.isRepo || status.refName !== input.headRefName) {
                return yield* new GitManagerError({
                  operation: "GitWorkflowService.createOrOpenChangeRequest",
                  cwd: input.cwd,
                  detail: `Expected reviewed branch '${input.headRefName}', but Git reports '${status.refName ?? "detached HEAD"}'.`,
                });
              }
              if (headSha !== input.expectedHeadSha) {
                return yield* new GitManagerError({
                  operation: "GitWorkflowService.createOrOpenChangeRequest",
                  cwd: input.cwd,
                  detail: `Reviewed HEAD '${input.expectedHeadSha}' moved to '${headSha}' before publication.`,
                });
              }
              return yield* gitManager.runStackedAction({
                actionId: input.actionId,
                cwd: input.cwd,
                action: "commit_push_pr",
                pullRequestBaseBranch: input.baseRefName,
                ...(input.threadId !== undefined ? { threadId: input.threadId } : {}),
                ...(input.commitMessage !== undefined
                  ? { commitMessage: input.commitMessage }
                  : {}),
                ...(input.pullRequestBodyNote !== undefined
                  ? { pullRequestBodyNote: input.pullRequestBodyNote }
                  : {}),
              });
            }),
          ),
          Effect.flatMap((result) =>
            gitManager.status({ cwd: input.cwd }).pipe(
              Effect.flatMap((status) => {
                const pr = status.pr;
                const fallbackPr = result.pr;
                const number = pr?.number ?? fallbackPr.number;
                const title = pr?.title ?? fallbackPr.title;
                const url = pr?.url ?? fallbackPr.url;
                const baseRefName = pr?.baseRef ?? fallbackPr.baseBranch;
                const headRefName = pr?.headRef ?? fallbackPr.headBranch;
                if (
                  number === undefined ||
                  title === undefined ||
                  url === undefined ||
                  baseRefName === undefined ||
                  headRefName === undefined
                ) {
                  return Effect.fail(
                    new GitManagerError({
                      operation: "GitWorkflowService.createOrOpenChangeRequest",
                      cwd: input.cwd,
                      detail: "Git action completed but no change request could be resolved.",
                    }),
                  );
                }
                if (baseRefName !== input.baseRefName) {
                  return Effect.fail(
                    new GitManagerError({
                      operation: "GitWorkflowService.createOrOpenChangeRequest",
                      cwd: input.cwd,
                      detail: `Published change request targets '${baseRefName}', but '${input.baseRefName}' is required.`,
                    }),
                  );
                }
                if (headRefName !== input.headRefName) {
                  return Effect.fail(
                    new GitManagerError({
                      operation: "GitWorkflowService.createOrOpenChangeRequest",
                      cwd: input.cwd,
                      detail: `Published change request uses head '${headRefName}', but '${input.headRefName}' is required.`,
                    }),
                  );
                }
                return Effect.succeed({
                  provider:
                    status.sourceControlProvider?.kind ?? SourceControlProviderKind.make("unknown"),
                  number,
                  title,
                  url,
                  baseRefName,
                  headRefName,
                  state: pr?.state ?? "open",
                  updatedAt: Option.none(),
                } satisfies ChangeRequest);
              }),
            ),
          ),
        );
      },
    ),
    resolveWorktreeBaseRemote: Effect.fn("GitWorkflowService.resolveWorktreeBaseRemote")(
      function (input) {
        return ensureGitCommand("GitWorkflowService.resolveWorktreeBaseRemote", input.cwd).pipe(
          Effect.andThen(git.resolveWorktreeBaseRemote(input)),
        );
      },
    ),
    fetchWorktreeBaseCommit: Effect.fn("GitWorkflowService.fetchWorktreeBaseCommit")(
      function (input) {
        return ensureGitCommand("GitWorkflowService.fetchWorktreeBaseCommit", input.cwd).pipe(
          Effect.andThen(git.fetchWorktreeBaseCommit(input)),
        );
      },
    ),
    resolveDefaultBranchName: Effect.fn("GitWorkflowService.resolveDefaultBranchName")(
      function (cwd, remoteName) {
        return ensureGitCommand("GitWorkflowService.resolveDefaultBranchName", cwd).pipe(
          Effect.andThen(git.resolveDefaultBranchName(cwd, remoteName)),
        );
      },
    ),
    // A bare project has no work tree to resolve; the driver checks the worktree belongs to `cwd`.
    removeWorktree: git.removeWorktree,
    pruneWorktrees: Effect.fn("GitWorkflowService.pruneWorktrees")(function (input) {
      return ensureGitCommand("GitWorkflowService.pruneWorktrees", input.cwd).pipe(
        Effect.andThen(git.pruneWorktrees(input)),
      );
    }),
    deleteMergedBranch: Effect.fn("GitWorkflowService.deleteMergedBranch")(function (input) {
      return ensureGitCommand("GitWorkflowService.deleteMergedBranch", input.cwd).pipe(
        Effect.andThen(
          git.execute({
            operation: "GitWorkflowService.deleteMergedBranch",
            cwd: input.cwd,
            args: ["branch", "-d", "--", input.branch],
            maxOutputBytes: 4_096,
          }),
        ),
        Effect.asVoid,
      );
    }),
    deleteLocalBranch: Effect.fn("GitWorkflowService.deleteLocalBranch")(function (input) {
      return ensureGitCommand("GitWorkflowService.deleteLocalBranch", input.cwd).pipe(
        Effect.andThen(git.deleteLocalBranch(input)),
      );
    }),
    createRef: Effect.fn("GitWorkflowService.createRef")(function (input, options) {
      return ensureGitCommand("GitWorkflowService.createRef", input.cwd).pipe(
        Effect.flatMap((handle) =>
          input.switchRef
            ? withCheckoutLease(
                handle.repository.rootPath,
                (options?.beforeCheckout ?? Effect.void).pipe(Effect.andThen(git.createRef(input))),
              )
            : git.createRef(input),
        ),
      );
    }),
    switchRef: Effect.fn("GitWorkflowService.switchRef")(function (input, options) {
      return ensureGitCommand("GitWorkflowService.switchRef", input.cwd).pipe(
        Effect.flatMap((handle) =>
          withCheckoutLease(
            handle.repository.rootPath,
            (options?.beforeCheckout ?? Effect.void).pipe(
              Effect.andThen(Effect.scoped(git.switchRef(input))),
            ),
          ),
        ),
      );
    }),
    renameBranch: Effect.fn("GitWorkflowService.renameBranch")(function (input) {
      return ensureGit("GitWorkflowService.renameBranch", input.cwd).pipe(
        Effect.andThen(git.renameBranch(input)),
      );
    }),
  });
});

/** @public */
export const make = Effect.gen(function* () {
  const gitManager = yield* GitManager.GitManager;
  return yield* makeWithGitManager(gitManager);
});

export const layer = Layer.effect(GitWorkflowService, make);

/**
 * Git-only workflow layer backed directly by `GitVcsDriver` without requiring `GitManager`
 * (pull-request / stacked-action operations fail if called).
 */
export const layerGitOnly = Layer.effect(
  GitWorkflowService,
  Effect.gen(function* () {
    const git = yield* GitVcsDriver.GitVcsDriver;
    const unsupported = (op: string) => Effect.die(`GitWorkflowService.layerGitOnly: ${op}`);
    return yield* makeWithGitManager({
      status: () => unsupported("status"),
      localStatus: () => unsupported("localStatus"),
      remoteStatus: () => unsupported("remoteStatus"),
      invalidateLocalStatus: () => Effect.void,
      invalidateRemoteStatus: () => Effect.void,
      invalidateStatus: () => Effect.void,
      resolvePullRequest: () => unsupported("resolvePullRequest"),
      preparePullRequestThread: () => unsupported("preparePullRequestThread"),
      runStackedAction: () => unsupported("runStackedAction"),
      createWorktree: (input, options) => git.createWorktree(input, options),
      updateWorktreeSubmodules: (input) => git.updateWorktreeSubmodules(input.worktreePath),
    });
  }),
);
