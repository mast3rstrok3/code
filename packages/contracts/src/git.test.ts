import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { GitRunStackedActionInput } from "./git.ts";

const decodeRunStackedActionInput = Schema.decodeUnknownSync(GitRunStackedActionInput);

describe("GitRunStackedActionInput", () => {
  it("accepts an explicit pull request base branch", () => {
    const parsed = decodeRunStackedActionInput({
      actionId: "action-1",
      cwd: "/repo",
      action: "create_pr",
      pullRequestBaseBranch: "release/next",
    });

    expect(parsed.pullRequestBaseBranch).toBe("release/next");
  });
});
