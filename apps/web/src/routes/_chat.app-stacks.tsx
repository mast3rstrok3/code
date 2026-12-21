import { EnvironmentId } from "@t3tools/contracts";
import { createFileRoute } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { AppStacksPage } from "../components/AppStacksPage";

const decodeEnvironmentId = Schema.decodeUnknownOption(EnvironmentId);

export const Route = createFileRoute("/_chat/app-stacks")({
  validateSearch: (raw: Record<string, unknown>): { env?: EnvironmentId | undefined } => ({
    env: Option.getOrUndefined(decodeEnvironmentId(raw.env)),
  }),
  component: AppStacksPage,
});
