import { describe, expect, it } from "vite-plus/test";

import { EnvironmentId, McpServerName, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { WORKSPACE_USER_PATH_PREFIX } from "@t3tools/provider-core/server/workspaceUserEnvironment";

import {
  acpMcpContext,
  acpRuntimeProcessEnvironment,
  acpUnnamedTextEndsInsideCode,
} from "./adapter.ts";

describe("acpMcpContext", () => {
  it("reaches gateway-routed servers over the stdio bridge when the agent takes no HTTP", () => {
    const endpoint = "http://127.0.0.1:3773/mcp";
    const context = acpMcpContext(
      {
        environmentId: EnvironmentId.make("environment"),
        threadId: ThreadId.make("thread"),
        providerSessionId: "session",
        providerInstanceId: ProviderInstanceId.make("fx"),
        endpoint,
        authorizationHeader: "Bearer session",
        browserToolsAvailable: false,
        tools: {
          servers: [
            {
              name: McpServerName.make("notes"),
              transport: {
                type: "http",
                url: `${endpoint}/up/notes`,
                headers: [{ name: "Authorization", value: "Bearer session", sensitive: true }],
              },
            },
          ],
          disabledSkills: [],
          fingerprint: "",
        },
      },
      { command: "/usr/bin/t3", entrypoint: undefined },
      true,
      undefined,
      undefined,
    );
    const bridged = context.servers.find((server) => server.name === "notes");
    expect(bridged).toMatchObject({
      command: "/usr/bin/t3",
      env: expect.arrayContaining([
        { name: "T3_ACP_MCP_ENDPOINT", value: `${endpoint}/up/notes` },
        { name: "T3_ACP_MCP_AUTHORIZATION", value: "Bearer session" },
      ]),
    });
    // An agent that takes HTTP gets the gateway address directly.
    expect(context.httpServers.find((server) => server.name === "notes")).toMatchObject({
      type: "http",
      url: `${endpoint}/up/notes`,
    });
  });
});

describe("acpUnnamedTextEndsInsideCode", () => {
  it("treats closed code and plain text as safe to split", () => {
    expect(acpUnnamedTextEndsInsideCode("Let me check `config.json`.")).toBe(false);
    expect(acpUnnamedTextEndsInsideCode("Use \\`escaped\\` ticks.")).toBe(false);
    expect(acpUnnamedTextEndsInsideCode("Here is the script:\n```bash\necho ok\n```\n")).toBe(
      false,
    );
    expect(acpUnnamedTextEndsInsideCode("I'll search **/*.ts for usages.")).toBe(false);
    expect(acpUnnamedTextEndsInsideCode("Checking")).toBe(false);
    expect(acpUnnamedTextEndsInsideCode("")).toBe(false);
  });
});

describe("acpRuntimeProcessEnvironment", () => {
  it("preserves host PATH when layering owner path prefix over an MCP overlay without PATH", () => {
    const env = acpRuntimeProcessEnvironment(
      { T3CODE_THREAD_ID: "thread-1" },
      {
        GH_TOKEN: "owner-token",
        [WORKSPACE_USER_PATH_PREFIX]: "/var/lib/code/gh-shim",
      },
      "/opt/code-node24/bin:/usr/bin:/bin",
    );
    expect(env.PATH).toBe("/var/lib/code/gh-shim:/opt/code-node24/bin:/usr/bin:/bin");
    expect(env.T3CODE_THREAD_ID).toBe("thread-1");
    expect(env.GH_TOKEN).toBe("owner-token");
    expect(env).not.toHaveProperty(WORKSPACE_USER_PATH_PREFIX);
  });

  it("does not inject PATH into the overlay when the owner sets no path prefix", () => {
    const env = acpRuntimeProcessEnvironment(
      { T3CODE_THREAD_ID: "thread-1" },
      { GH_TOKEN: "owner-token" },
      "/usr/bin:/bin",
    );
    expect(env).toEqual({ T3CODE_THREAD_ID: "thread-1", GH_TOKEN: "owner-token" });
    expect(env).not.toHaveProperty("PATH");
  });
});
