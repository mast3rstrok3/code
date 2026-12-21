import { EnvironmentId } from "@t3tools/contracts";
import { createFileRoute } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { AppReviewsPage } from "../components/AppReviewsPage";

const decodeEnvironmentId = Schema.decodeUnknownOption(EnvironmentId);

export const Route = createFileRoute("/_chat/app-reviews")({
  validateSearch: (
    raw: Record<string, unknown>,
  ): { env?: EnvironmentId | undefined; review?: string | undefined } => ({
    env: Option.getOrUndefined(decodeEnvironmentId(raw.env)),
    review:
      typeof raw.review === "string" && raw.review.trim() ? raw.review.slice(0, 200) : undefined,
  }),
  component: AppReviewsPage,
});
