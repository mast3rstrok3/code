import {
  OrchestratorMcpFailure,
  type SkillCatalog,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as SkillsPlugin from "../../../skills/SkillsPlugin.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

/** The skills an agent may start on its own, so it knows when one fits without loading it. */
const skillToolDescription = ({ pluginName, skills }: SkillCatalog) =>
  [
    `T3 Code's skills: instructions for a kind of task. Load one and follow it when the task matches a skill below, when the user writes \`$${pluginName}:<name>\` or \`/${pluginName}:<name>\` (any ${pluginName} skill, listed or not), or when a loaded skill says to call the Skill tool with a name. Returns the instructions and the skill's folder; read the files it links from there, or pass \`path\`.`,
    "",
    ...skills
      .filter((skill) => !skill.userInvocationOnly)
      .map((skill) => `- ${skill.name}: ${skill.description}`),
  ].join("\n");

export const makeSkillToolkit = (catalog: SkillCatalog) =>
  Toolkit.make(
    Tool.make("skill", {
      description: skillToolDescription(catalog),
      parameters: Schema.Struct({
        name: TrimmedNonEmptyString.annotate({
          description: `The skill, such as \`tdd\` or \`${catalog.pluginName}:tdd\`.`,
        }),
        path: Schema.optionalKey(
          TrimmedNonEmptyString.annotate({
            description: "A file the skill links, relative to its folder. Omit for the skill.",
          }),
        ),
      }),
      success: Schema.Struct({
        name: Schema.String,
        directory: Schema.optionalKey(Schema.String),
        content: Schema.String,
      }),
      failure: OrchestratorMcpFailure,
      failureMode: "return",
      dependencies: [
        McpInvocationContext.McpInvocationContext,
        McpProviderSessions.McpProviderSessions,
        SkillsPlugin.SkillsPlugin,
      ],
    })
      .annotate(Tool.Title, "Load a skill")
      .annotate(Tool.Readonly, true)
      .annotate(Tool.Destructive, false)
      .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutBundledSkills),
  );
