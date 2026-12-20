import type { AppStackBundlePlan } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  appStackStartDraft,
  resolveAppStackStart,
  retargetAppStackStart,
  toggleAppStackStartApp,
  toggleAppStackStartService,
} from "./appStackStart.ts";

const plan: AppStackBundlePlan = {
  app: "rudi",
  branch: "fix/login",
  members: [
    {
      app: "rudi",
      repository: "rudi",
      worktreePath: "/w/rudi",
      found: true,
      baseBranch: "dev",
      services: ["api", "codex-runner"],
    },
    { app: "cortex", repository: "cortex", found: false, baseBranch: "dev", services: ["web"] },
  ],
};

describe("resolveAppStackStart", () => {
  it("starts a worktree without a plan alone, in the namespace the user named", () => {
    const draft = { ...appStackStartDraft(" /w/Rudi/ "), namespace: "My Login Fix" };
    expect(resolveAppStackStart(draft, null, "fix/login").create).toEqual({
      worktreePath: "/w/Rudi",
      displayName: "Rudi fix/login",
      gitBranch: "fix/login",
      namespace: "my-login-fix",
      variant: "dev",
    });
    expect(resolveAppStackStart(appStackStartDraft(" "), null, null).create).toBeNull();
  });

  it("sends the checked apps, the left-out services and the worktrees that are missing", () => {
    const bundled = toggleAppStackStartApp(appStackStartDraft("/w/rudi"), plan, "cortex", true);
    const start = resolveAppStackStart(
      { ...toggleAppStackStartService(bundled, "rudi", "codex-runner", false), namespace: "typed" },
      plan,
      "fix/login",
    );
    expect(start.create).toMatchObject({
      bundle: ["cortex"],
      omitServices: { rudi: ["codex-runner"] },
      namespace: "rudi-dev",
    });
    expect(start.createWorktrees?.bundle).toEqual(["cortex"]);
    expect(start.namespacePlaceholder).toBeNull();
    expect(start.members[0]?.services).toEqual([
      { name: "api", included: true, locked: true },
      { name: "codex-runner", included: false, locked: false },
    ]);
  });

  it("drops one contract's choices when the variant changes", () => {
    const bundled = toggleAppStackStartApp(appStackStartDraft("/w/rudi"), plan, "cortex", true);
    const prod = retargetAppStackStart(bundled, { variant: "prod" });
    const { create } = resolveAppStackStart(prod, plan, null);
    expect(create).toMatchObject({ variant: "prod", namespace: "rudi-prod" });
    expect(create).not.toHaveProperty("bundle");
  });

  it("starts every app of a platform worktree and nothing once all are unchecked", () => {
    const platform = { ...plan, app: null, platform: true };
    let draft = appStackStartDraft("/w/infra");
    expect(resolveAppStackStart(draft, platform, null).create?.bundle).toEqual(["rudi", "cortex"]);
    for (const app of ["rudi", "cortex"]) {
      draft = toggleAppStackStartApp(draft, platform, app, false);
    }
    expect(resolveAppStackStart(draft, platform, null).create).toBeNull();
  });
});
