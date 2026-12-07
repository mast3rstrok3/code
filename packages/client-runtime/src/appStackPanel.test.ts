import type {
  AppStack,
  AppStackAutoCreateResult,
  AppStackBundlePlan,
  AppStackPod,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  type AppStackStatusFilter,
  appStackBulkDeleteConfirmation,
  appStackBulkDeleteFailureMessage,
  appStackBundleApps,
  appStackBundleMemberDescription,
  appStackMatchesStatusFilter,
  appStackPlatformMembers,
  appStackProtectionAction,
  appStackRangeIds,
  appStackSelectionState,
  appStackStartShape,
  appStackStatusFilterCounts,
  autoCreateNotice,
  defaultAppStackBundleSelection,
  deleteAppStacks,
  isProtectedAppStack,
  missingAppStackBundleMembers,
  normalizePreviewHref,
  orderAppStacksForPanel,
  previewForPod,
  primaryPreviewForStack,
  reconcileAppStackIds,
  shouldPollAppStacks,
} from "./appStackPanel.ts";

const makeStack = (input: Partial<AppStack> = {}): AppStack => ({
  id: "hero-dev",
  uuid: "hero-dev",
  userId: "user-1",
  worktreePath: "/repo/hero",
  composePath: "infra/compose/compose.app-dev.yml",
  displayName: "hero",
  description: null,
  status: "running",
  namespace: "hero-dev",
  services: [],
  serviceCount: 0,
  lastError: null,
  errorCount: 0,
  createdAt: "2026-06-25T00:00:00.000Z",
  updatedAt: "2026-06-25T00:00:00.000Z",
  ...input,
});

const makePod = (input: Partial<AppStackPod> = {}): AppStackPod => ({
  name: "web-7cdbbbfdd8-l9mpx",
  phase: "Running",
  readyContainerCount: 1,
  totalContainerCount: 1,
  restartCount: 0,
  ownerKind: "ReplicaSet",
  ownerName: "web-7cdbbbfdd8",
  containers: [{ name: "web", ready: true, restartCount: 0, state: "running" }],
  ...input,
});

describe("AppStackPanel URL helpers", () => {
  it("polls while a current or listed stack is transitioning", () => {
    expect(shouldPollAppStacks(makeStack({ status: "starting" }), [])).toBe(true);
    expect(shouldPollAppStacks(makeStack(), [makeStack({ status: "stopping" })])).toBe(true);
    expect(shouldPollAppStacks(makeStack(), [makeStack()])).toBe(false);
  });

  it("prefers frontend aliases when choosing the primary stack preview", () => {
    const stack = makeStack({
      services: [
        { name: "backend", status: "running", previewUrl: "https://api-hero-dev.example.test" },
        { name: "web", status: "running", previewUrl: "https://hero-dev.example.test" },
      ],
      previewUrls: {
        backend: "https://api-hero-dev.example.test",
        web: "https://hero-dev.example.test",
      },
    });

    expect(primaryPreviewForStack(stack)).toEqual({
      serviceName: "web",
      url: "https://hero-dev.example.test/",
    });
  });

  it("also treats app as a frontend alias", () => {
    const stack = makeStack({
      services: [
        { name: "backend", status: "running", previewUrl: "https://api-hero-dev.example.test" },
        { name: "app", status: "running", previewUrl: "https://hero-dev.example.test" },
      ],
    });

    expect(primaryPreviewForStack(stack)?.serviceName).toBe("app");
  });

  it("prefers an explicit pod preview URL", () => {
    const stack = makeStack();
    const pod = makePod({
      previewUrl: "https://explicit.example.test",
      previewServiceName: "keycloak",
    });

    expect(previewForPod(pod, stack)).toEqual({
      serviceName: "keycloak",
      url: "https://explicit.example.test/",
    });
  });

  it("falls back to matching pod containers against stack service URLs", () => {
    const stack = makeStack({
      services: [{ name: "web", status: "running", previewUrl: "https://hero-dev.example.test" }],
      previewUrls: { web: "https://hero-dev.example.test" },
    });

    expect(previewForPod(makePod(), stack)).toEqual({
      serviceName: "web",
      url: "https://hero-dev.example.test/",
    });
  });

  it("does not return invalid preview hrefs", () => {
    const stack = makeStack({
      services: [{ name: "web", status: "running", previewUrl: "javascript:alert(1)" }],
      previewUrls: { web: "javascript:alert(1)" },
    });

    expect(normalizePreviewHref("javascript:alert(1)")).toBe(null);
    expect(previewForPod(makePod(), stack)).toBe(null);
  });
});

describe("AppStackPanel list management", () => {
  it("shows the current stack once and orders remaining stacks by update time", () => {
    const current = makeStack({ id: "current", worktreePath: "/repo/current" });
    const older = makeStack({
      id: "older",
      worktreePath: "/repo/older",
      updatedAt: "2026-06-24T00:00:00.000Z",
    });
    const newer = makeStack({
      id: "newer",
      worktreePath: "/repo/newer",
      updatedAt: "2026-06-26T00:00:00.000Z",
    });

    expect(
      orderAppStacksForPanel({
        currentStack: current,
        listedStacks: [older, current, newer],
        currentWorktreePath: "/repo/current/",
      }).map((stack) => stack.id),
    ).toEqual(["current", "newer", "older"]);
  });

  it("includes current-query data when the general list is stale", () => {
    const current = makeStack({ id: "current", worktreePath: "/repo/current" });
    const other = makeStack({ id: "other", worktreePath: "/repo/other" });

    expect(
      orderAppStacksForPanel({
        currentStack: current,
        listedStacks: [other],
        currentWorktreePath: "/repo/current",
      }).map((stack) => stack.id),
    ).toEqual(["current", "other"]);
  });

  it("keeps the worktree's prod stack beside its current dev stack", () => {
    const dev = makeStack({ id: "hero-dev", worktreePath: "/repo/hero", variant: "dev" });
    const prod = makeStack({
      id: "hero-prod",
      worktreePath: "/repo/hero",
      composePath: "infra/compose/compose.app-prod.yml",
      variant: "prod",
    });
    const staleDev = makeStack({ id: "hero-dev-old", worktreePath: "/repo/hero", variant: "dev" });

    expect(
      orderAppStacksForPanel({
        currentStack: dev,
        listedStacks: [staleDev, prod, dev],
        currentWorktreePath: "/repo/hero",
      }).map((stack) => stack.id),
    ).toEqual(["hero-dev", "hero-prod"]);
  });

  it("reconciles stale selection and derives tri-state select-all state", () => {
    const first = makeStack({ id: "first" });
    const second = makeStack({ id: "second" });
    const reconciled = reconcileAppStackIds(new Set(["first", "missing"]), [first, second]);

    expect(reconciled).toEqual(new Set(["first"]));
    expect(appStackSelectionState(reconciled, [first, second])).toEqual({
      checked: false,
      indeterminate: true,
    });
    expect(appStackSelectionState(new Set(["first", "second"]), [first, second])).toEqual({
      checked: true,
      indeterminate: false,
    });
    expect(appStackSelectionState(new Set(), [first, second])).toEqual({
      checked: false,
      indeterminate: false,
    });
  });

  it("partitions stacks by status filter", () => {
    const stacks = [
      makeStack({ id: "running", status: "running" }),
      makeStack({ id: "starting", status: "starting" }),
      makeStack({ id: "stopping", status: "stopping" }),
      makeStack({ id: "stopped", status: "stopped" }),
      makeStack({ id: "error", status: "error" }),
    ];
    const idsFor = (filter: AppStackStatusFilter) =>
      stacks.filter((stack) => appStackMatchesStatusFilter(stack, filter)).map(({ id }) => id);

    expect(idsFor("running")).toEqual(["running", "starting", "stopping"]);
    expect(idsFor("stopped")).toEqual(["stopped"]);
    expect(idsFor("error")).toEqual(["error"]);
    expect(idsFor("all")).toHaveLength(5);
    expect(appStackStatusFilterCounts(stacks)).toEqual({
      all: 5,
      running: 3,
      stopped: 1,
      error: 1,
    });
  });

  it("covers the anchor-to-target range in list order for shift-click", () => {
    const stacks = ["a", "b", "c", "d"].map((id) => makeStack({ id }));

    expect(appStackRangeIds(stacks, "b", "d")).toEqual(["b", "c", "d"]);
    expect(appStackRangeIds(stacks, "d", "b")).toEqual(["b", "c", "d"]);
    // An anchor the filter hid, or none yet, selects only the clicked stack.
    expect(appStackRangeIds(stacks, "hidden", "c")).toEqual(["c"]);
    expect(appStackRangeIds(stacks, null, "c")).toEqual(["c"]);
    expect(appStackRangeIds(stacks, "a", "hidden")).toEqual([]);
  });

  it("builds bulk-delete confirmation and partial failure copy", () => {
    expect(appStackBulkDeleteConfirmation(2)).toBe(
      "Delete 2 App Stacks?\nThis will remove their Kubernetes namespaces.",
    );
    expect(appStackBulkDeleteConfirmation(1)).toBe(
      "Delete 1 App Stack?\nThis will remove its Kubernetes namespace.",
    );
    expect(
      appStackBulkDeleteFailureMessage(
        [{ stack: makeStack({ id: "broken", displayName: "Broken stack" }), message: "Denied" }],
        3,
      ),
    ).toBe("Failed to delete 1 of 3 App Stacks. Broken stack: Denied");
    expect(appStackBulkDeleteFailureMessage([], 2)).toBeNull();
  });

  it("deletes each bundle once and reports a failure against every selected member", async () => {
    const deleted: string[] = [];
    const failures = await deleteAppStacks(
      [
        makeStack({ id: "rudi", bundleId: "bundle-a" }),
        makeStack({ id: "cortex", bundleId: "bundle-a" }),
        makeStack({ id: "solo" }),
        makeStack({ id: "web", bundleId: "bundle-b" }),
      ],
      async (stack) => {
        deleted.push(stack.id);
        return stack.id === "web" ? "Denied" : null;
      },
    );
    expect(deleted).toEqual(["rudi", "solo", "web"]);
    expect(failures.map(({ stack, message }) => [stack.id, message])).toEqual([["web", "Denied"]]);
  });
});

describe("autoCreateNotice", () => {
  const makeResult = (input: Partial<AppStackAutoCreateResult> = {}): AppStackAutoCreateResult => ({
    stack: makeStack(),
    created: true,
    frontendUrl: null,
    frontendServiceName: null,
    ...input,
  });

  it("returns null for fresh creates", () => {
    expect(autoCreateNotice(makeResult())).toBe(null);
  });

  it("names the worktrees a bundle start created", () => {
    expect(
      autoCreateNotice(
        makeResult({
          createdWorktreePaths: ["/repos/cortex.worktrees/x", "/repos/chat.worktrees/x"],
        }),
      ),
    ).toEqual({
      kind: "created-worktrees",
      message:
        "Created worktrees for the bundle: /repos/cortex.worktrees/x, /repos/chat.worktrees/x",
      url: null,
      stackId: "hero-dev",
    });
  });

  it("reports an already-running stack with its URL and id", () => {
    const notice = autoCreateNotice(
      makeResult({
        created: false,
        alreadyRunning: true,
        message: "An app stack for this worktree/branch is already running.",
        frontendUrl: "https://code-feat-x-frontend-a1b2c3d4-dev.example.test",
      }),
    );

    expect(notice).toEqual({
      kind: "already-running",
      message: "An app stack for this worktree/branch is already running.",
      url: "https://code-feat-x-frontend-a1b2c3d4-dev.example.test",
      stackId: "hero-dev",
    });
  });

  it("reports reserved branches without a stack", () => {
    const notice = autoCreateNotice(
      makeResult({
        created: false,
        reserved: true,
        stack: null,
        message: null,
        frontendUrl: "https://code-dev.example.test",
      }),
    );

    expect(notice).toEqual({
      kind: "reserved",
      message: "This branch is served by the standing deployment; no dev stack was created.",
      url: "https://code-dev.example.test",
      stackId: null,
    });
  });
});

describe("app stack protection", () => {
  it("reads protection defensively so an older server is not shown as protected", () => {
    expect(isProtectedAppStack(makeStack({}))).toBe(false);
    expect(isProtectedAppStack(makeStack({ protected: null }))).toBe(false);
    expect(isProtectedAppStack(makeStack({ protected: true }))).toBe(true);
  });

  it("labels the toggle by what pressing it does", () => {
    const unprotected = appStackProtectionAction(makeStack({ displayName: "hero" }));
    expect(unprotected.label).toBe("Protect");
    expect(unprotected.nextProtected).toBe(true);
    expect(unprotected.ariaLabel).toBe("Protect hero from automatic teardown");

    const guarded = appStackProtectionAction(makeStack({ displayName: "hero", protected: true }));
    expect(guarded.label).toBe("Protected");
    expect(guarded.nextProtected).toBe(false);
    expect(guarded.ariaLabel).toBe("Stop protecting hero from automatic teardown");
  });
});

describe("appStackBundleApps", () => {
  const rudi = makeStack({ id: "rudi", app: "rudi", bundleId: "rudi" });
  const cortex = makeStack({ id: "cortex", app: "cortex", bundleId: "rudi" });
  const other = makeStack({ id: "chat", app: "chat", bundleId: "chat" });

  it("lists the stack's own app first, then the other members of its bundle", () => {
    expect(appStackBundleApps(cortex, [rudi, cortex, other])).toEqual(["cortex", "rudi"]);
  });

  it("returns null for a standalone stack", () => {
    expect(appStackBundleApps(makeStack({ app: "rudi" }), [rudi, cortex])).toBe(null);
  });
});

describe("appStackBundleMemberDescription", () => {
  const member = {
    app: "cortex",
    repository: "cortex",
    worktreePath: "/repos/cortex.worktrees/feature-x",
    found: false,
    baseBranch: "dev",
  };
  const describeMember = (overrides: { own?: boolean; selected?: boolean; found?: boolean }) =>
    appStackBundleMemberDescription(
      { ...member, found: overrides.found ?? false },
      { own: overrides.own ?? false, selected: overrides.selected ?? true, branch: "feature/x" },
    );

  it("says an unchecked app stays on its standing dev copy", () => {
    expect(describeMember({ selected: false })).toBe("Standing dev copy");
  });

  it("shows the existing worktree of a checked app", () => {
    expect(describeMember({ found: true })).toBe("/repos/cortex.worktrees/feature-x");
  });

  it("says where a missing worktree will be created and from which branch", () => {
    expect(describeMember({})).toBe(
      "New worktree /repos/cortex.worktrees/feature-x from origin/feature/x, else origin/dev",
    );
  });
});

describe("starting from a platform worktree", () => {
  const member = (app: string, found: boolean) => ({
    app,
    repository: app,
    worktreePath: `/repos/features/feature-x/${app}`,
    found,
    baseBranch: "dev",
    services: ["backend", "frontend"],
  });
  const platformPlan: AppStackBundlePlan = {
    app: null,
    branch: "feature/x",
    platform: true,
    members: [member("rudi", true), member("chat", false), member("cortex", false)],
  };
  const appPlan: AppStackBundlePlan = {
    app: "rudi",
    branch: "feature/x",
    members: [member("rudi", true), member("chat", false)],
  };

  it("checks every app of a platform plan and only the own app of an app plan", () => {
    expect([...defaultAppStackBundleSelection(platformPlan)]).toEqual(["rudi", "chat", "cortex"]);
    expect([...defaultAppStackBundleSelection(appPlan)]).toEqual([]);
  });

  it("starts the checked apps and leaves out services only of apps that run", () => {
    expect(
      appStackStartShape(platformPlan, new Set(["rudi", "chat"]), {
        rudi: ["frontend"],
        cortex: ["backend"],
        chat: [],
      }),
    ).toEqual({ bundle: ["rudi", "chat"], omitServices: { rudi: ["frontend"] } });
    expect(appStackStartShape(appPlan, new Set(), { rudi: ["frontend"] })).toEqual({
      bundle: [],
      omitServices: { rudi: ["frontend"] },
    });
  });

  it("refuses a platform start with no app checked", () => {
    expect(appStackStartShape(platformPlan, new Set(), {})).toBe(null);
  });

  it("names the checked apps whose worktrees a start would create", () => {
    expect(
      missingAppStackBundleMembers(platformPlan, new Set(["rudi", "chat"])).map((m) => m.app),
    ).toEqual(["chat"]);
  });

  it("lists the stacks a platform record started", () => {
    const record = makeStack({ id: "infra", platform: true, bundleId: "infra", app: null });
    const rudi = makeStack({ id: "rudi", app: "rudi", bundleId: "infra" });
    const other = makeStack({ id: "chat", app: "chat", bundleId: "chat" });
    expect(appStackPlatformMembers(record, [record, rudi, other])).toEqual([rudi]);
    expect(appStackPlatformMembers(rudi, [record, rudi, other])).toEqual([]);
  });
});
