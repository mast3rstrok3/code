import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import { isSkillDisabled } from "@t3tools/shared/agentTools";
import * as Effect from "effect/Effect";

import * as SkillsPlugin from "../../../skills/SkillsPlugin.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import type { makeSkillToolkit } from "./tools.ts";

export const layer = (toolkit: ReturnType<typeof makeSkillToolkit>) =>
  McpToolAccess.toLayer(toolkit, {
    skill: McpToolAccess.readsAsCaller(({ name, path }) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        const plugin = yield* SkillsPlugin.SkillsPlugin;
        const { pluginName } = plugin.catalog;
        const qualified = `${pluginName}:${SkillsPlugin.bundledSkillName(pluginName, name)}`;
        const sessions = yield* McpProviderSessions.McpProviderSessions;
        const thread = scope.thread;
        const session = thread === undefined ? undefined : yield* sessions.read(thread.threadId);
        if (isSkillDisabled(session?.tools?.disabledSkills ?? [], qualified)) {
          return yield* new OrchestratorMcpFailure({
            code: "capability_denied",
            message: `The user turned off ${qualified} for this thread.`,
          });
        }
        return yield* plugin
          .load({ name, path })
          .pipe(
            Effect.mapError(
              (error) =>
                new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
            ),
          );
      }),
    ),
  });
