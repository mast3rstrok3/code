import {
  AppReviewDocument,
  AppReviewEvidence,
  AppReviewId,
  AppReviewRecord,
  AppReviewScope,
  AppReviewStatus,
  IsoDateTime,
  ThreadId,
  TurnId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import type { ProjectionRepositoryError } from "../Errors.ts";

export const ProjectionThreadAppReview = Schema.Struct({
  reviewId: AppReviewId,
  sourceThreadId: ThreadId,
  reviewThreadId: ThreadId,
  appReviewScope: Schema.NullOr(AppReviewScope),
  sourceTurnId: Schema.NullOr(TurnId),
  status: AppReviewStatus,
  document: AppReviewDocument,
  evidence: AppReviewEvidence,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ProjectionThreadAppReview = typeof ProjectionThreadAppReview.Type;

export const GetProjectionThreadAppReviewInput = Schema.Struct({
  reviewId: AppReviewId,
});
export type GetProjectionThreadAppReviewInput = typeof GetProjectionThreadAppReviewInput.Type;

export const ListProjectionThreadAppReviewsByThreadInput = Schema.Struct({
  threadId: ThreadId,
});
export type ListProjectionThreadAppReviewsByThreadInput =
  typeof ListProjectionThreadAppReviewsByThreadInput.Type;

export const ListRecentProjectionThreadAppReviewsInput = Schema.Struct({
  limit: Schema.Int,
});
export type ListRecentProjectionThreadAppReviewsInput =
  typeof ListRecentProjectionThreadAppReviewsInput.Type;

/** A review row without its evidence, which carries every screenshot and test result. */
export const ProjectionThreadAppReviewHeader = ProjectionThreadAppReview.mapFields(
  Struct.omit(["evidence"]),
);
export type ProjectionThreadAppReviewHeader = typeof ProjectionThreadAppReviewHeader.Type;

export function appReviewRecordToProjection(record: AppReviewRecord): ProjectionThreadAppReview {
  return {
    reviewId: record.id,
    sourceThreadId: record.sourceThreadId,
    reviewThreadId: record.reviewThreadId,
    appReviewScope: record.appReviewScope ?? null,
    sourceTurnId: record.sourceTurnId,
    status: record.status,
    document: record.document,
    evidence: record.evidence,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function projectionThreadAppReviewToRecord(row: ProjectionThreadAppReview): AppReviewRecord {
  return {
    id: row.reviewId,
    sourceThreadId: row.sourceThreadId,
    reviewThreadId: row.reviewThreadId,
    ...(row.appReviewScope === null ? {} : { appReviewScope: row.appReviewScope }),
    sourceTurnId: row.sourceTurnId,
    status: row.status,
    document: row.document,
    evidence: row.evidence,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface ProjectionThreadAppReviewRepositoryShape {
  readonly upsert: (
    row: ProjectionThreadAppReview,
  ) => Effect.Effect<void, ProjectionRepositoryError>;
  readonly getById: (
    input: GetProjectionThreadAppReviewInput,
  ) => Effect.Effect<Option.Option<ProjectionThreadAppReview>, ProjectionRepositoryError>;
  /** Reviews where the thread is the source or the review thread, oldest first. */
  readonly listByThreadId: (
    input: ListProjectionThreadAppReviewsByThreadInput,
  ) => Effect.Effect<ReadonlyArray<ProjectionThreadAppReview>, ProjectionRepositoryError>;
  /** Every thread's reviews, most recently changed first. */
  readonly listRecent: (
    input: ListRecentProjectionThreadAppReviewsInput,
  ) => Effect.Effect<ReadonlyArray<ProjectionThreadAppReviewHeader>, ProjectionRepositoryError>;
}

export class ProjectionThreadAppReviewRepository extends Context.Service<
  ProjectionThreadAppReviewRepository,
  ProjectionThreadAppReviewRepositoryShape
>()("t3/persistence/Services/ProjectionThreadAppReviews/ProjectionThreadAppReviewRepository") {}
