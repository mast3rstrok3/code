import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { APP_REVIEW_STATUS_LABELS } from "@t3tools/client-runtime/app-review";
import type { AppReviewSummary, EnvironmentId } from "@t3tools/contracts";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { part, plural, T, useGT } from "gt-react";
import { ArrowLeftIcon, LoaderIcon, MessageSquareIcon, RefreshCwIcon } from "lucide-react";

import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useRecentAppReviews, useThreadAppReviews } from "~/state/appReview";
import { useThreadShell } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";
import { AppReviewDocument } from "./AppReviewDocument";
import { PageEnvironmentSelect, usePageEnvironmentId } from "./PageEnvironmentSelect";
import { RelativeTime } from "./RelativeTime";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { SidebarInset } from "./ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "./WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "./WorkspacePageHeader";

/** Every thread's App Reviews in an environment, newest change first. */
export function AppReviewsPage() {
  const gt = useGT();
  const navigate = useNavigate({ from: "/app-reviews" });
  const search = useSearch({ from: "/_chat/app-reviews" });
  const environmentId = usePageEnvironmentId(search.env);
  const reviews = useRecentAppReviews(environmentId);
  const summaries = reviews.data ?? [];
  const selected = summaries.find((summary) => summary.id === search.appReview) ?? null;

  const select = (reviewId: string | undefined) =>
    void navigate({ search: (current) => ({ ...current, appReview: reviewId }), replace: true });

  return (
    <SidebarInset
      {...workspaceAreaProps("app-reviews", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`App Reviews breadcrumb`}>
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">
              <T>App Reviews</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <div className="min-w-0 flex-1" />
        <div
          className="flex items-center gap-1 [-webkit-app-region:no-drag]"
          data-workspace-titlebar-controls
        >
          <PageEnvironmentSelect
            value={environmentId}
            onChange={(env) => void navigate({ search: { env }, replace: true })}
          />
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={reviews.refresh}
            disabled={environmentId === null || reviews.isPending}
            aria-label={gt`Refresh App Reviews`}
          >
            <RefreshCwIcon className={cn("size-3.5", reviews.isPending && "animate-spin")} />
          </Button>
        </div>
      </WorkspacePageHeader>

      <div className="grid min-h-0 flex-1 md:grid-cols-[20rem_minmax(0,1fr)]">
        <div
          className={cn(
            "min-h-0 overflow-y-auto border-border md:border-r",
            selected !== null && "hidden md:block",
          )}
        >
          {reviews.error && summaries.length === 0 ? (
            <p className="p-6 text-center text-sm text-destructive">{reviews.error}</p>
          ) : reviews.isPending && summaries.length === 0 ? (
            <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
              <LoaderIcon className="size-4 animate-spin" />
              <T>Loading App Reviews</T>
            </div>
          ) : summaries.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              <T>No App Reviews yet. Ask an agent in a thread to run one.</T>
            </p>
          ) : environmentId === null ? null : (
            <ul className="divide-y divide-border">
              {summaries.map((summary) => (
                <li key={summary.id}>
                  <ReviewRow
                    summary={summary}
                    environmentId={environmentId}
                    selected={summary.id === selected?.id}
                    onSelect={() => select(summary.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={cn("min-h-0 overflow-y-auto", selected === null && "hidden md:block")}>
          {selected !== null && environmentId !== null ? (
            <ReviewDetail
              summary={selected}
              environmentId={environmentId}
              onBack={() => select(undefined)}
            />
          ) : (
            <p className="p-6 text-center text-sm text-muted-foreground">
              <T>Pick a review to read it.</T>
            </p>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}

function ReviewRow(props: {
  readonly summary: AppReviewSummary;
  readonly environmentId: EnvironmentId;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const gt = useGT();
  const { summary } = props;
  const thread = useThreadShell(scopeThreadRef(props.environmentId, summary.reviewThreadId));
  return (
    <button
      type="button"
      onClick={props.onSelect}
      aria-current={props.selected ? "true" : undefined}
      className={cn(
        "flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-accent",
        props.selected && "bg-accent",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {summary.brief || thread?.title || gt`App Review`}
        </span>
        <Badge variant="outline" size="sm">
          {APP_REVIEW_STATUS_LABELS[summary.status]}
        </Badge>
      </span>
      <span className="truncate text-xs text-muted-foreground">
        {thread?.title ?? summary.reviewThreadId}
      </span>
      <span className="text-2xs text-muted-foreground">
        {summary.checkCount > 0
          ? `${gt`${{ passed: summary.checkCount - summary.failedCheckCount }}/${{ total: summary.checkCount }} checks passed`} · `
          : null}
        {summary.findingCount > 0
          ? `${gt`${plural(
              { count: summary.findingCount },
              {
                one: part`${{ count: summary.findingCount }} finding`,
                other: part`${{ count: summary.findingCount }} findings`,
              },
            )}`} · `
          : null}
        <RelativeTime timestamp={summary.updatedAt} />
      </span>
    </button>
  );
}

function ReviewDetail(props: {
  readonly summary: AppReviewSummary;
  readonly environmentId: EnvironmentId;
  readonly onBack: () => void;
}) {
  const gt = useGT();
  const threadRef = scopeThreadRef(props.environmentId, props.summary.reviewThreadId);
  const thread = useThreadShell(threadRef);
  const reviews = useThreadAppReviews(threadRef);
  const record = reviews.data?.find((review) => review.id === props.summary.id) ?? null;
  return (
    <div>
      <div className="flex items-center gap-2 border-b border-border px-4 py-2">
        <Button
          size="icon-xs"
          variant="ghost"
          className="md:hidden"
          onClick={props.onBack}
          aria-label={gt`Back to App Reviews`}
        >
          <ArrowLeftIcon className="size-3.5" />
        </Button>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {props.summary.brief || gt`App Review`}
        </span>
        {thread ? (
          <Button
            size="xs"
            variant="ghost"
            render={
              <Link to="/$environmentId/$threadId" params={buildThreadRouteParams(threadRef)} />
            }
          >
            <MessageSquareIcon className="size-3.5" />
            <T>Open thread</T>
          </Button>
        ) : null}
      </div>
      {record !== null ? (
        <AppReviewDocument record={record} environmentId={props.environmentId} />
      ) : reviews.error ? (
        <p className="p-6 text-center text-sm text-destructive">{reviews.error}</p>
      ) : (
        <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
          <LoaderIcon className="size-4 animate-spin" />
          <T>Loading review</T>
        </div>
      )}
    </div>
  );
}
