import { assert, it, vi } from "@effect/vitest";
import { NodeId, ProviderSessionId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderSessionManager from "./ProviderSessionManager.ts";
import * as RuntimeRequestService from "./RuntimeRequestService.ts";

it.effect("fails an answer to a card left by the removed workflow question tool", () => {
  const threadId = ThreadId.make("thread-workflow-question");
  const providerSessionId = ProviderSessionId.make("provider-session-workflow-question");
  const requestId = RuntimeRequestId.make("workflow-user-input-session-1");
  const respondToRuntimeRequest = vi.fn(() => Effect.void);
  const getSession = vi.fn(() => Effect.succeedSome({ respondToRuntimeRequest } as never));
  const layerTest = RuntimeRequestService.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(ProjectionStore.ProjectionStoreV2)({
          getRuntimeRequest: () =>
            Effect.succeed({
              id: requestId,
              nodeId: NodeId.make(`node:workflow-user-input:${requestId}`),
              providerTurnId: null,
              nativeRequestRef: null,
              kind: "user_input",
              status: "resolved",
              responseCapability: { type: "live", providerSessionId },
              createdAt: DateTime.makeUnsafe("2026-11-10T00:00:00.000Z"),
              resolvedAt: DateTime.makeUnsafe("2026-11-10T00:00:01.000Z"),
            }),
        }),
        Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({ get: getSession }),
      ),
    ),
  );

  return Effect.gen(function* () {
    const service = yield* RuntimeRequestService.RuntimeRequestServiceV2;
    const error = yield* service
      .respond({ threadId, providerSessionId, requestId, answers: { voice: ["Fold"] } })
      .pipe(Effect.flip);

    assert.equal(error.reason, "request-not-resumable");
    assert.equal(respondToRuntimeRequest.mock.calls.length, 0);
  }).pipe(Effect.provide(layerTest));
});
