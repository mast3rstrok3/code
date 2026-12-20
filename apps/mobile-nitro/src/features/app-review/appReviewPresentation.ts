import type {
  AppReviewCheckStatus,
  AppReviewFindingSeverity,
  AppReviewStatus,
} from "@t3tools/contracts";
import { type Msg, msg } from "gt-i18n";

import type { Theme } from "../../ui/theme.ts";

export const CHECK_STATUS_LABELS: Record<AppReviewCheckStatus, string | Msg> = {
  pending: msg("Pending"),
  passed: msg("Passed"),
  failed: msg("Failed"),
  blocked: msg({ context: "App Review check status" })`Blocked`,
  "not-applicable": msg("Not applicable"),
};

export const SEVERITY_LABELS: Record<AppReviewFindingSeverity, string | Msg> = {
  blocker: msg({ context: "App Review finding severity" })`Blocker`,
  major: msg({ context: "App Review finding severity" })`Major`,
  minor: msg({ context: "App Review finding severity" })`Minor`,
  note: msg({ context: "App Review finding severity" })`Note`,
};

/** apps/mobile's appReviewRecordStyle, as the status icon and its color. */
export function reviewStatusIcon(theme: Theme, status: AppReviewStatus) {
  switch (status) {
    case "pending":
      return { icon: "circle", color: theme.tertiary };
    case "running":
      return { icon: "circle.inset.filled", color: theme.working };
    case "passed":
      return { icon: "checkmark.circle.fill", color: theme.online };
    case "failed":
      return { icon: "xmark.circle.fill", color: theme.danger };
  }
}

export function checkStatusColor(theme: Theme, status: AppReviewCheckStatus) {
  if (status === "passed") return theme.online;
  return status === "failed" || status === "blocked" ? theme.danger : theme.muted;
}

export function severityColor(theme: Theme, severity: AppReviewFindingSeverity) {
  switch (severity) {
    case "blocker":
      return theme.danger;
    case "major":
      return theme.warningForeground;
    case "minor":
      return theme.foreground;
    case "note":
      return theme.muted;
  }
}
