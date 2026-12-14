import { describe, expect, it } from "vite-plus/test";

import {
  WORKSPACE_USER_PATH_PREFIX,
  mergeWorkspaceEnvironment,
  withWorkspaceUserEnvironment,
} from "./workspaceUserEnvironment.ts";

describe("withWorkspaceUserEnvironment", () => {
  it("prepends the owner path prefix ahead of base PATH and strips the internal key", () => {
    const env = withWorkspaceUserEnvironment(
      { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: "/home/test" },
      { GH_TOKEN: "tok", [WORKSPACE_USER_PATH_PREFIX]: "/var/lib/code/gh-shim" },
    );
    expect(env.PATH).toBe("/var/lib/code/gh-shim:/usr/local/bin:/usr/bin:/bin");
    expect(env.GH_TOKEN).toBe("tok");
    expect(env).not.toHaveProperty(WORKSPACE_USER_PATH_PREFIX);
  });

  it("does not duplicate the prefix if base PATH already starts with it", () => {
    const env = withWorkspaceUserEnvironment(
      { PATH: "/var/lib/code/gh-shim:/usr/bin:/bin" },
      { [WORKSPACE_USER_PATH_PREFIX]: "/var/lib/code/gh-shim" },
    );
    expect(env.PATH).toBe("/var/lib/code/gh-shim:/usr/bin:/bin");
  });

  it("preserves owner PATH when base has no PATH", () => {
    const env = withWorkspaceUserEnvironment(
      { T3CODE_THREAD_ID: "thread-1" },
      {
        PATH: "/usr/bin:/bin",
        [WORKSPACE_USER_PATH_PREFIX]: "/var/lib/code/gh-shim",
      },
    );
    expect(env.PATH).toBe("/var/lib/code/gh-shim:/usr/bin:/bin");
  });
});

describe("mergeWorkspaceEnvironment", () => {
  it("merges overlay PATH ahead of base PATH without dropping vendor or host entries", () => {
    const env = mergeWorkspaceEnvironment(
      {
        PATH: "/var/lib/code/gh-shim:/vendor/bin:/usr/bin:/bin",
        HOME: "/home/nils",
      },
      {
        PATH: "/var/lib/code/gh-shim:/usr/bin:/bin",
        T3CODE_THREAD_ID: "thread-1",
      },
    );
    expect(env.PATH).toBe("/var/lib/code/gh-shim:/usr/bin:/bin:/vendor/bin");
    expect(env.HOME).toBe("/home/nils");
    expect(env.T3CODE_THREAD_ID).toBe("thread-1");
  });
});
