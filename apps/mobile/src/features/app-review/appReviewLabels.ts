import type {
  AppReviewCheckStatus,
  AppReviewFindingSeverity,
  AppReviewRecordingStatus,
  AppReviewTestResult,
} from "@t3tools/contracts";
import { msg, type Msg } from "gt-react-native";

export const CHECK_STATUS_LABELS: Record<AppReviewCheckStatus, string | Msg> = {
  pending: msg("Pending"),
  passed: msg("Passed"),
  failed: msg("Failed"),
  blocked: msg({ context: "status of an App Review check" })`Blocked`,
  "not-applicable": msg("Not applicable"),
};

export const TEST_STATUS_LABELS: Record<AppReviewTestResult["status"], string> = {
  passed: msg("Passed"),
  failed: msg("Failed"),
};

export const RECORDING_STATUS_LABELS: Record<AppReviewRecordingStatus, string | Msg> = {
  "not-started": msg("Not started"),
  recording: msg({ context: "status: a recording is in progress" })`Recording`,
  saved: msg({ context: "status of a recording" })`Saved`,
  failed: msg("Failed"),
};

export const SEVERITY_LABELS: Record<AppReviewFindingSeverity, string | Msg> = {
  blocker: msg({ context: "severity of an App Review finding" })`Blocker`,
  major: msg({ context: "severity of an App Review finding" })`Major`,
  minor: msg({ context: "severity of an App Review finding" })`Minor`,
  note: msg({ context: "severity of an App Review finding" })`Note`,
};
