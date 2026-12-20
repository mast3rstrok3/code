import { useAtomValue } from "@effect/atom-react";
import { createAppReviewEnvironmentAtoms } from "@t3tools/client-runtime/state/app-review";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime.ts";
import { useMessages } from "../i18n/messages.ts";
import { formatQueryError } from "./forge.ts";

const appReviewEnvironment = createAppReviewEnvironmentAtoms(connectionAtomRuntime);

/** The thread's App Reviews, oldest first, live while the caller is mounted; null until loaded. */
export function useThreadAppReviews({ environmentId, threadId }: ScopedThreadRef) {
  const m = useMessages();
  const result = useAtomValue(appReviewEnvironment.thread({ environmentId, input: { threadId } }));
  return {
    data: AsyncResult.getOrElse(result, () => null),
    error: result._tag === "Failure" ? formatQueryError(result.cause, m) : null,
  };
}
