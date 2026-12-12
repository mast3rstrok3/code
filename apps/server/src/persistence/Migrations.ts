import * as Migrator from "effect/sql/Migrator";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as DatabaseMigrationProgress from "./DatabaseMigrationProgress.ts";
import {
  DATABASE_MIGRATION_PROGRESS_MESSAGE,
  DATABASE_MIGRATIONS_FINISHED_MESSAGE,
  DATABASE_MIGRATIONS_STARTED_MESSAGE,
} from "@t3tools/shared/databaseMigrationLog";
import { reconcileV2PreviewMigration } from "./reconcileV2PreviewMigration.ts";
import Migration0102 from "./Migrations/055_OrchestrationV2.ts";
import Migration0103 from "./Migrations/056_RemoveRedundantProjectionIndexes.ts";
import Migration0104 from "./Migrations/057_ScheduledTaskWebhooks.ts";
import Migration0107 from "./Migrations/059_McpAppModelContext.ts";
import Migration0106 from "./Migrations/106_WorkflowEventHistory.ts";
import Migration0108 from "./Migrations/108_RetireQuickWorkflowPresets.ts";
import Migration0105 from "./Migrations/058_WebhookRelayDeliveries.ts";

import Migration0001 from "./Migrations/001_OrchestrationEvents.ts";
import Migration0002 from "./Migrations/002_OrchestrationCommandReceipts.ts";
import Migration0003 from "./Migrations/003_CheckpointDiffBlobs.ts";
import Migration0004 from "./Migrations/004_ProviderSessionRuntime.ts";
import Migration0005 from "./Migrations/005_Projections.ts";
import Migration0006 from "./Migrations/006_ProjectionThreadSessionRuntimeModeColumns.ts";
import Migration0007 from "./Migrations/007_ProjectionThreadMessageAttachments.ts";
import Migration0008 from "./Migrations/008_ProjectionThreadActivitySequence.ts";
import Migration0009 from "./Migrations/009_ProviderSessionRuntimeMode.ts";
import Migration0010 from "./Migrations/010_ProjectionThreadsRuntimeMode.ts";
import Migration0011 from "./Migrations/011_OrchestrationThreadCreatedRuntimeMode.ts";
import Migration0012 from "./Migrations/012_ProjectionThreadsInteractionMode.ts";
import Migration0013 from "./Migrations/013_ProjectionThreadProposedPlans.ts";
import Migration0014 from "./Migrations/014_ProjectionThreadProposedPlanImplementation.ts";
import Migration0015 from "./Migrations/015_ProjectionTurnsSourceProposedPlan.ts";
import Migration0016 from "./Migrations/016_CanonicalizeModelSelections.ts";
import Migration0017 from "./Migrations/017_ProjectionThreadsArchivedAt.ts";
import Migration0018 from "./Migrations/018_ProjectionThreadsArchivedAtIndex.ts";
import Migration0019 from "./Migrations/019_ProjectionSnapshotLookupIndexes.ts";
import Migration0020 from "./Migrations/020_AuthAccessManagement.ts";
import Migration0021 from "./Migrations/021_AuthSessionClientMetadata.ts";
import Migration0022 from "./Migrations/022_AuthSessionLastConnectedAt.ts";
import Migration0023 from "./Migrations/023_ProjectionThreadShellSummary.ts";
import Migration0024 from "./Migrations/024_BackfillProjectionThreadShellSummary.ts";
import Migration0025 from "./Migrations/025_CleanupInvalidProjectionPendingApprovals.ts";
import Migration0026 from "./Migrations/026_CanonicalizeModelSelectionOptions.ts";
import Migration0027 from "./Migrations/027_ProviderSessionRuntimeInstanceId.ts";
import Migration0028 from "./Migrations/028_ProjectionThreadSessionInstanceId.ts";
import Migration0029 from "./Migrations/029_ProjectionThreadDetailOrderingIndexes.ts";
import Migration0030 from "./Migrations/030_ProjectionThreadShellArchiveIndexes.ts";
import Migration0031 from "./Migrations/031_AuthAuthorizationScopes.ts";
import Migration0032 from "./Migrations/032_AuthPairingProofKeyThumbprint.ts";
import Migration0035 from "./Migrations/035_ProjectionThreadsOwnerUserId.ts";
import Migration0044 from "./Migrations/044_BackfillProjectionThreadOwnerUserId.ts";
import Migration0045 from "./Migrations/045_ProjectionThreadDevReviews.ts";
import Migration0046 from "./Migrations/046_ProjectionThreadsWorkflowColumns.ts";
import Migration0047 from "./Migrations/047_ProjectionThreadSpecs.ts";
import Migration0048 from "./Migrations/048_ProjectionThreadPlanningTickets.ts";
import Migration0049 from "./Migrations/049_ProjectionThreadPlanningReviewCycles.ts";
import Migration0050 from "./Migrations/050_ProjectionThreadLoadedSpecBundles.ts";
import Migration0051 from "./Migrations/051_ProjectionImplementationRuns.ts";
import Migration0053 from "./Migrations/053_ScopePlanningReviewCycleMessageIndex.ts";
import Migration0054 from "./Migrations/054_ProjectionThreadDevReviewEvidenceColumn.ts";
import Migration0055 from "./Migrations/055_RejectLegacyWorkflowDatabase.ts";
import Migration0056 from "./Migrations/056_ProjectionWorkflowSubagentBatches.ts";
import Migration0057 from "./Migrations/057_WorkflowArtifactLineage.ts";
import Migration0058 from "./Migrations/058_PlanningTicketPlannedFileChanges.ts";
import Migration0059 from "./Migrations/059_WorkflowPresetsAndFastFeatureRuns.ts";
import Migration0062 from "./Migrations/062_DevReviewSourceProposedPlan.ts";
import Migration0033 from "./Migrations/033_ProjectionThreadsSettled.ts";
import Migration0034 from "./Migrations/034_ProjectionThreadsSnoozed.ts";
import Migration0063 from "./Migrations/063_ProjectionThreadTitleRegeneration.ts";
import Migration0036 from "./Migrations/036_ProjectionThreadsPinned.ts";
import Migration0037 from "./Migrations/037_ProjectionTurnsKeysetIndex.ts";
import Migration0038 from "./Migrations/038_ProjectionThreadsPinOrderKey.ts";
import Migration0039 from "./Migrations/039_ProjectionProjectsDefaultThreadEnvMode.ts";
import Migration0040 from "./Migrations/040_ProjectionProjectFaviconPath.ts";
import Migration0041 from "./Migrations/041_AuthSessionClientConnection.ts";
import Migration0042 from "./Migrations/042_ProjectionThreadLinkedPullRequest.ts";
import Migration0043 from "./Migrations/043_ProjectionThreadsUnsettledAt.ts";
import Migration0087 from "./Migrations/044_ClearAutomaticProjectModelDefaults.ts";
import Migration0069 from "./Migrations/069_ProjectionDevReviewWorkflowRuns.ts";
import Migration0070 from "./Migrations/070_WorkflowParentIdentity.ts";
import Migration0071 from "./Migrations/071_AppReviewRename.ts";
import Migration0072 from "./Migrations/072_BinaryAppReviewResults.ts";
import Migration0073 from "./Migrations/073_ProjectionThreadMessageWorkflowPromptId.ts";
import Migration0074 from "./Migrations/074_PlanningTicketAppReviewMetadata.ts";
import Migration0075 from "./Migrations/075_ProjectionThreadWorkflowStepModels.ts";
import Migration0076 from "./Migrations/076_ProjectionThreadWorkflowPause.ts";
import Migration0077 from "./Migrations/077_ProjectionProjectsPreviewRecordingMode.ts";
import Migration0078 from "./Migrations/078_ProjectionThreadWorkflowStepCycles.ts";
import Migration0079 from "./Migrations/079_PlanningTicketAppReviewScope.ts";
import Migration0080 from "./Migrations/080_ProjectionThreadWorkflowStepReviewParts.ts";
import Migration0082 from "./Migrations/082_ProjectionThreadWorkflowImplementationSettings.ts";
import Migration0083 from "./Migrations/083_OrchestrationCommandReceiptResults.ts";
import Migration0084 from "./Migrations/084_AppReviewScope.ts";
import Migration0088 from "./Migrations/045_ProjectionProjectsAutoPull.ts";
import Migration0089 from "./Migrations/046_RepairAutomaticSettlementTimestamps.ts";
import Migration0090 from "./Migrations/047_ProjectionProjectIcon.ts";
import Migration0127 from "./Migrations/077_RepairBooleanSettledOverride.ts";
import Migration0128 from "./Migrations/078_DropOrchestrationEventCorrelationIndex.ts";
import Migration0129 from "./Migrations/079_DelegatedRecoveryIndexes.ts";
import Migration0146 from "./Migrations/096_RepairStaleTitleRegeneration.ts";
import Migration0147 from "./Migrations/097_IssueTrackerBindings.ts";
import Migration0148 from "./Migrations/098_ActiveShellIndexIndexes.ts";
import Migration0149 from "./Migrations/099_BackgroundRecoveryIndexes.ts";
import Migration0150 from "./Migrations/100_TurnStartReadIndexes.ts";
import Migration0151 from "./Migrations/101_DelegatedTaskReadIndexes.ts";
import Migration0152 from "./Migrations/102_ThreadItemCounts.ts";
import Migration0153 from "./Migrations/103_IssueTrackerAdditionalScopes.ts";
import Migration0154 from "./Migrations/104_ProjectionProjectsTrackedFolders.ts";
import Migration0155 from "./Migrations/105_TaskFolders.ts";
import Migration0156 from "./Migrations/106_WorktreePathKeyIndex.ts";
import Migration0157 from "./Migrations/107_DeferredSlashCommandIndex.ts";
import Migration0158 from "./Migrations/108_AgentFeedback.ts";
import Migration0159 from "./Migrations/109_IssueTrackerAccounts.ts";
import Migration0160 from "./Migrations/110_Workflows.ts";
import Migration0161 from "./Migrations/111_SupersededRunAttemptIndex.ts";
import Migration0162 from "./Migrations/112_LayoutCommandApprovals.ts";
import Migration0163 from "./Migrations/113_WorkflowSkippedRuns.ts";
import Migration0164 from "./Migrations/114_WorkflowRunIndexes.ts";
import Migration0165 from "./Migrations/115_WorkflowRunTags.ts";
import Migration0166 from "./Migrations/116_ForkHistoryMembership.ts";
import Migration0167 from "./Migrations/117_WorkflowMailSender.ts";
import Migration0168 from "./Migrations/118_WorkflowPools.ts";
import Migration0169 from "./Migrations/119_WorkflowRunSubject.ts";
import Migration0170 from "./Migrations/120_PeerLinkReachabilityErrors.ts";
import Migration0171 from "./Migrations/121_AgentFeedbackErrorCode.ts";
import Migration0172 from "./Migrations/122_WorkflowOpenedRunReceipts.ts";
import Migration0173 from "./Migrations/123_WorkflowRunTagIndex.ts";
import Migration0174 from "./Migrations/124_PullRequestThreadIndex.ts";
import Migration0175 from "./Migrations/125_WorkflowRunReferenceLookup.ts";
import Migration0176 from "./Migrations/126_ScheduledTaskPendingOutcome.ts";
import Migration0177 from "./Migrations/127_ScheduledRunPromptIndex.ts";
import Migration0178 from "./Migrations/128_RunRestartContinuationIndex.ts";
import Migration0179 from "./Migrations/129_PendingSettleScripts.ts";
import Migration0180 from "./Migrations/130_CleanMessageSearchIndex.ts";
import Migration0181 from "./Migrations/131_WorkflowRunResultPreviews.ts";
import Migration0182 from "./Migrations/132_DropCommandReceiptSequenceIndex.ts";
import Migration0183 from "./Migrations/133_StripStoredToolOutputImageBytes.ts";
import Migration0184 from "./Migrations/134_RefreshLinkLabelSearchText.ts";
import Migration0185 from "./Migrations/135_ScheduledTaskGateScript.ts";

import Migration0091 from "./Migrations/048_ProjectionThreadBranchPullRequest.ts";
import Migration0092 from "./Migrations/049_ProjectionThreadsActiveOrderKey.ts";
import Migration0093 from "./Migrations/050_ProjectionThreadPullRequests.ts";
import Migration0095 from "./Migrations/095_PlanningTicketAppReviewCommands.ts";
import Migration0094 from "./Migrations/051_ProjectionThreadMessageContext.ts";
import Migration0096 from "./Migrations/052_ProjectionThreadTitleState.ts";
import Migration0097 from "./Migrations/053_PullRequestFilesViewed.ts";
import Migration0098 from "./Migrations/098_ProjectionProjectsOwnerUserId.ts";
import Migration0099 from "./Migrations/054_ProjectionThreadsAutoSettleDisabledAt.ts";
import Migration0100 from "./Migrations/100_PlanningTicketAppStack.ts";
import Migration0101 from "./Migrations/101_PlanningTicketProject.ts";
import Migration0109 from "./Migrations/060_ThreadSnapshotWindowIndexes.ts";
import Migration0110 from "./Migrations/061_PullRequestReviewGuides.ts";
import Migration0111 from "./Migrations/062_ThreadFailureLookupIndex.ts";
import Migration0130 from "./Migrations/080_ScheduledTaskThreadMode.ts";
import Migration0131 from "./Migrations/081_ProjectionMessageSearchText.ts";
import Migration0132 from "./Migrations/082_TurnItemConversationIndex.ts";
import Migration0133 from "./Migrations/083_CommandReadIndexes.ts";
import Migration0134 from "./Migrations/084_LastExecutedRunIndex.ts";
import Migration0135 from "./Migrations/085_TurnItemCounts.ts";
import Migration0136 from "./Migrations/086_QueuedTurnInputIndex.ts";
import Migration0137 from "./Migrations/087_ProjectionProjectsCustomTitle.ts";
import Migration0138 from "./Migrations/088_TurnItemTypeStatusIndex.ts";
import Migration0139 from "./Migrations/089_ShellThreadReadIndexes.ts";
import Migration0140 from "./Migrations/090_AuthConnectDevices.ts";
import Migration0141 from "./Migrations/091_AuthConnectDeniedRequests.ts";
import Migration0142 from "./Migrations/092_QueuedTurnInputIndexJsonValid.ts";
import Migration0143 from "./Migrations/093_ProviderTurnAttemptIndex.ts";
import Migration0144 from "./Migrations/094_TurnItemMessageOrdinalIndex.ts";
import Migration0145 from "./Migrations/095_TurnItemInlineWorkOutput.ts";

import Migration0112 from "./Migrations/064_CanonicalizeThreadPullRequestLinks.ts";

import Migration0113 from "./Migrations/065_CodexUsageNativeTurnIndex.ts";

import Migration0114 from "./Migrations/066_RepairClientSettlementTimestamps.ts";

import Migration0115 from "./Migrations/067_WebhookDedupe.ts";
import Migration0116 from "./Migrations/116_ScheduledTaskWorkflow.ts";
import Migration0117 from "./Migrations/117_ScheduledTaskWorkflowDefaultModel.ts";
import Migration0118 from "./Migrations/068_ShellStopRequestIndex.ts";
import Migration0119 from "./Migrations/069_ThreadMessageSearch.ts";
import Migration0120 from "./Migrations/070_PeerLinks.ts";
import Migration0121 from "./Migrations/071_PeerLinkFence.ts";
import Migration0122 from "./Migrations/072_WaitingLinkRequestIndex.ts";
import Migration0123 from "./Migrations/073_ActiveTurnItemIndexes.ts";
import Migration0124 from "./Migrations/074_ExcludeAttachmentPlaceholdersFromSearch.ts";
import Migration0125 from "./Migrations/075_SubagentDeliveryState.ts";
import Migration0126 from "./Migrations/076_ProjectionProjectsPinArchive.ts";

export const migrationEntries = [
  [1, "OrchestrationEvents", Migration0001],
  [2, "OrchestrationCommandReceipts", Migration0002],
  [3, "CheckpointDiffBlobs", Migration0003],
  [4, "ProviderSessionRuntime", Migration0004],
  [5, "Projections", Migration0005],
  [6, "ProjectionThreadSessionRuntimeModeColumns", Migration0006],
  [7, "ProjectionThreadMessageAttachments", Migration0007],
  [8, "ProjectionThreadActivitySequence", Migration0008],
  [9, "ProviderSessionRuntimeMode", Migration0009],
  [10, "ProjectionThreadsRuntimeMode", Migration0010],
  [11, "OrchestrationThreadCreatedRuntimeMode", Migration0011],
  [12, "ProjectionThreadsInteractionMode", Migration0012],
  [13, "ProjectionThreadProposedPlans", Migration0013],
  [14, "ProjectionThreadProposedPlanImplementation", Migration0014],
  [15, "ProjectionTurnsSourceProposedPlan", Migration0015],
  [16, "CanonicalizeModelSelections", Migration0016],
  [17, "ProjectionThreadsArchivedAt", Migration0017],
  [18, "ProjectionThreadsArchivedAtIndex", Migration0018],
  [19, "ProjectionSnapshotLookupIndexes", Migration0019],
  [20, "AuthAccessManagement", Migration0020],
  [21, "AuthSessionClientMetadata", Migration0021],
  [22, "AuthSessionLastConnectedAt", Migration0022],
  [23, "ProjectionThreadShellSummary", Migration0023],
  [24, "BackfillProjectionThreadShellSummary", Migration0024],
  [25, "CleanupInvalidProjectionPendingApprovals", Migration0025],
  [26, "CanonicalizeModelSelectionOptions", Migration0026],
  [27, "ProviderSessionRuntimeInstanceId", Migration0027],
  [28, "ProjectionThreadSessionInstanceId", Migration0028],
  [29, "ProjectionThreadDetailOrderingIndexes", Migration0029],
  [30, "ProjectionThreadShellArchiveIndexes", Migration0030],
  [31, "AuthAuthorizationScopes", Migration0031],
  [32, "AuthPairingProofKeyThumbprint", Migration0032],
  [33, "ProjectionThreadsSettled", Migration0033],
  [34, "ProjectionThreadsSnoozed", Migration0034],
  [35, "ProjectionThreadsOwnerUserId", Migration0035],
  [36, "ProjectionThreadsPinned", Migration0036],
  [37, "ProjectionTurnsKeysetIndex", Migration0037],
  [38, "ProjectionThreadsPinOrderKey", Migration0038],
  [39, "ProjectionProjectsDefaultThreadEnvMode", Migration0039],
  [40, "ProjectionProjectFaviconPath", Migration0040],
  [41, "AuthSessionClientConnection", Migration0041],
  [42, "ProjectionThreadLinkedPullRequest", Migration0042],
  [43, "ProjectionThreadsUnsettledAt", Migration0043],
  [44, "BackfillProjectionThreadOwnerUserId", Migration0044],
  [45, "ProjectionThreadDevReviews", Migration0045],
  [46, "ProjectionThreadsWorkflowColumns", Migration0046],
  [47, "ProjectionThreadSpecs", Migration0047],
  [48, "ProjectionThreadPlanningTickets", Migration0048],
  [49, "ProjectionThreadPlanningReviewCycles", Migration0049],
  [50, "ProjectionThreadLoadedSpecBundles", Migration0050],
  [51, "ProjectionImplementationRuns", Migration0051],
  [53, "ScopePlanningReviewCycleMessageIndex", Migration0053],
  [54, "ProjectionThreadDevReviewEvidenceColumn", Migration0054],
  [55, "RejectLegacyWorkflowDatabase", Migration0055],
  [56, "ProjectionWorkflowSubagentBatches", Migration0056],
  [57, "WorkflowArtifactLineage", Migration0057],
  [58, "PlanningTicketPlannedFileChanges", Migration0058],
  [59, "WorkflowPresetsAndFastFeatureRuns", Migration0059],
  // Fork databases may already be at migration 59, which means upstream's new
  // 33/34 migrations would be skipped. Re-run their idempotent effects at the
  // next available IDs so existing databases receive the same columns.
  [60, "ProjectionThreadsSettledCompatibility", Migration0033],
  [61, "ProjectionThreadsSnoozedCompatibility", Migration0034],
  [62, "DevReviewSourceProposedPlan", Migration0062],
  [63, "ProjectionThreadTitleRegeneration", Migration0063],
  // Fork databases may already be at migration 63, which means the upstream
  // 36-40 migrations are skipped. Re-run their idempotent effects at new IDs.
  [64, "ProjectionThreadsPinnedCompatibility", Migration0036],
  [65, "ProjectionTurnsKeysetIndexCompatibility", Migration0037],
  [66, "ProjectionThreadsPinOrderKeyCompatibility", Migration0038],
  [67, "ProjectionProjectsDefaultThreadEnvModeCompatibility", Migration0039],
  [68, "ProjectionProjectFaviconPathCompatibility", Migration0040],
  [69, "ProjectionDevReviewWorkflowRuns", Migration0069],
  [70, "WorkflowParentIdentity", Migration0070],
  [71, "AppReviewRename", Migration0071],
  [72, "BinaryAppReviewResults", Migration0072],
  [73, "ProjectionThreadMessageWorkflowPromptId", Migration0073],
  [74, "PlanningTicketAppReviewMetadata", Migration0074],
  [75, "ProjectionThreadWorkflowStepModels", Migration0075],
  [76, "ProjectionThreadWorkflowPause", Migration0076],
  [77, "ProjectionProjectsPreviewRecordingMode", Migration0077],
  [78, "ProjectionThreadWorkflowStepCycles", Migration0078],
  [79, "PlanningTicketAppReviewScope", Migration0079],
  [80, "ProjectionThreadWorkflowStepReviewParts", Migration0080],
  [81, "AuthSessionClientConnectionCompatibility", Migration0041],
  [82, "ProjectionThreadWorkflowImplementationSettings", Migration0082],
  [83, "OrchestrationCommandReceiptResults", Migration0083],
  [84, "AppReviewScope", Migration0084],
  // Fork databases may already be at migration 84, which means upstream's
  // 42/43 migrations are skipped. Re-run their idempotent effects at new IDs.
  [85, "ProjectionThreadLinkedPullRequestCompatibility", Migration0042],
  [86, "ProjectionThreadsUnsettledAtCompatibility", Migration0043],
  // Upstream assigned this migration ID 44 after the fork had already used
  // that ID. Run the same migration at the next fork-safe ID.
  [87, "ClearAutomaticProjectModelDefaults", Migration0087],
  // Upstream later reused IDs 45-47. Run those migrations at unused fork IDs.
  [88, "ProjectionProjectsAutoPull", Migration0088],
  [89, "RepairAutomaticSettlementTimestamps", Migration0089],
  [90, "ProjectionProjectIcon", Migration0090],
  [91, "ProjectionThreadBranchPullRequest", Migration0091],
  [92, "ProjectionThreadsActiveOrderKey", Migration0092],
  [93, "ProjectionThreadPullRequests", Migration0093],
  [94, "ProjectionThreadMessageContext", Migration0094],
  [95, "PlanningTicketAppReviewCommands", Migration0095],
  // Upstream IDs 52-53 are also taken by the fork. Run them at unused fork IDs.
  [96, "ProjectionThreadTitleState", Migration0096],
  [97, "PullRequestFilesViewed", Migration0097],
  [98, "ProjectionProjectsOwnerUserId", Migration0098],
  // Upstream ID 54 is also taken by the fork. Run it at the next unused fork ID.
  [99, "ProjectionThreadsAutoSettleDisabledAt", Migration0099],
  [100, "PlanningTicketAppStack", Migration0100],
  [101, "PlanningTicketProject", Migration0101],
  // Upstream 55 through 58 overlap the fork's existing migration ledger.
  [102, "OrchestrationV2", Migration0102],
  [103, "RemoveRedundantProjectionIndexes", Migration0103],
  [104, "ScheduledTaskWebhooks", Migration0104],
  [105, "WebhookRelayDeliveries", Migration0105],
  [106, "WorkflowEventHistory", Migration0106],
  // Upstream ID 59 is already in the fork ledger.
  [107, "McpAppModelContext", Migration0107],
  [108, "RetireQuickWorkflowPresets", Migration0108],
  // Upstream 60 through 62 overlap the fork's existing migration ledger. Upstream 63
  // (DropUnusedV1Projections) is not run: the fork's workflow metadata layer still
  // reads and writes those V1 projections.
  [109, "ThreadSnapshotWindowIndexes", Migration0109],
  [110, "PullRequestReviewGuides", Migration0110],
  [111, "ThreadFailureLookupIndex", Migration0111],
  [112, "CanonicalizeThreadPullRequestLinks", Migration0112],
  [113, "CodexUsageNativeTurnIndex", Migration0113],
  [114, "RepairClientSettlementTimestamps", Migration0114],
  [115, "WebhookDedupe", Migration0115],
  [116, "ScheduledTaskWorkflow", Migration0116],
  [117, "ScheduledTaskWorkflowDefaultModel", Migration0117],
  // Upstream 68 through 76 overlap the fork's existing migration ledger.
  [118, "ShellStopRequestIndex", Migration0118],
  [119, "ThreadMessageSearch", Migration0119],
  [120, "PeerLinks", Migration0120],
  [121, "PeerLinkFence", Migration0121],
  [122, "WaitingLinkRequestIndex", Migration0122],
  [123, "ActiveTurnItemIndexes", Migration0123],
  [124, "ExcludeAttachmentPlaceholdersFromSearch", Migration0124],
  [125, "SubagentDeliveryState", Migration0125],
  [126, "ProjectionProjectsPinArchive", Migration0126],
  // Upstream 77 through 79 overlap the fork's existing migration ledger.
  [127, "RepairBooleanSettledOverride", Migration0127],
  [128, "DropOrchestrationEventCorrelationIndex", Migration0128],
  [129, "DelegatedRecoveryIndexes", Migration0129],
  // Upstream 80 through 95 overlap the fork's existing migration ledger.
  [130, "ScheduledTaskThreadMode", Migration0130],
  [131, "ProjectionMessageSearchText", Migration0131],
  [132, "TurnItemConversationIndex", Migration0132],
  [133, "CommandReadIndexes", Migration0133],
  [134, "LastExecutedRunIndex", Migration0134],
  [135, "TurnItemCounts", Migration0135],
  [136, "QueuedTurnInputIndex", Migration0136],
  [137, "ProjectionProjectsCustomTitle", Migration0137],
  [138, "TurnItemTypeStatusIndex", Migration0138],
  [139, "ShellThreadReadIndexes", Migration0139],
  [140, "AuthConnectDevices", Migration0140],
  [141, "AuthConnectDeniedRequests", Migration0141],
  [142, "QueuedTurnInputIndexJsonValid", Migration0142],
  [143, "ProviderTurnAttemptIndex", Migration0143],
  [144, "TurnItemMessageOrdinalIndex", Migration0144],
  [145, "TurnItemInlineWorkOutput", Migration0145],
  // Upstream 96 through 119 overlap the fork's existing migration ledger.
  [146, "RepairStaleTitleRegeneration", Migration0146],
  [147, "IssueTrackerBindings", Migration0147],
  [148, "ActiveShellIndexIndexes", Migration0148],
  [149, "BackgroundRecoveryIndexes", Migration0149],
  [150, "TurnStartReadIndexes", Migration0150],
  [151, "DelegatedTaskReadIndexes", Migration0151],
  [152, "ThreadItemCounts", Migration0152],
  [153, "IssueTrackerAdditionalScopes", Migration0153],
  [154, "ProjectionProjectsTrackedFolders", Migration0154],
  [155, "TaskFolders", Migration0155],
  [156, "WorktreePathKeyIndex", Migration0156],
  [157, "DeferredSlashCommandIndex", Migration0157],
  [158, "AgentFeedback", Migration0158],
  [159, "IssueTrackerAccounts", Migration0159],
  [160, "Workflows", Migration0160],
  [161, "SupersededRunAttemptIndex", Migration0161],
  [162, "LayoutCommandApprovals", Migration0162],
  [163, "WorkflowSkippedRuns", Migration0163],
  [164, "WorkflowRunIndexes", Migration0164],
  [165, "WorkflowRunTags", Migration0165],
  [166, "ForkHistoryMembership", Migration0166],
  [167, "WorkflowMailSender", Migration0167],
  [168, "WorkflowPools", Migration0168],
  [169, "WorkflowRunSubject", Migration0169],
  // Upstream 120 through 133 overlap the fork's existing migration ledger.
  [170, "PeerLinkReachabilityErrors", Migration0170],
  [171, "AgentFeedbackErrorCode", Migration0171],
  [172, "WorkflowOpenedRunReceipts", Migration0172],
  [173, "WorkflowRunTagIndex", Migration0173],
  [174, "PullRequestThreadIndex", Migration0174],
  [175, "WorkflowRunReferenceLookup", Migration0175],
  [176, "ScheduledTaskPendingOutcome", Migration0176],
  [177, "ScheduledRunPromptIndex", Migration0177],
  [178, "RunRestartContinuationIndex", Migration0178],
  [179, "PendingSettleScripts", Migration0179],
  [180, "CleanMessageSearchIndex", Migration0180],
  [181, "WorkflowRunResultPreviews", Migration0181],
  [182, "DropCommandReceiptSequenceIndex", Migration0182],
  [183, "StripStoredToolOutputImageBytes", Migration0183],
  // Upstream 134 and 135 overlap the fork's existing migration ledger.
  [184, "RefreshLinkLabelSearchText", Migration0184],
  [185, "ScheduledTaskGateScript", Migration0185],
] as const;

export const migrationManifest = migrationEntries.map(([id, name]) => [id, name] as const);

const makeMigrationLoader = (throughId?: number) =>
  Migrator.fromRecord(
    Object.fromEntries(
      migrationEntries
        .filter(([id]) => throughId === undefined || id <= throughId)
        .map(([id, name, migration]) => [`${id}_${name}`, migration]),
    ),
  );

// The fork runs upstream's V2 migration (upstream id 55) at id 102.
const FIRST_V2_MIGRATION_ID = 102;

export function skippedV2Migrations(
  recorded: ReadonlyArray<{ readonly id: number; readonly name: string }>,
  throughId?: number,
): string[] {
  const latestRecordedId = Math.max(0, ...recorded.map((row) => row.id));
  const recordedNames = new Map(recorded.map((row) => [row.id, row.name]));
  return migrationManifest.flatMap(([id, name]) => {
    if (
      id < FIRST_V2_MIGRATION_ID ||
      id > latestRecordedId ||
      (throughId !== undefined && id > throughId)
    )
      return [];
    const recordedName = recordedNames.get(id);
    return recordedName === name ? [] : [`${id}_${name} (recorded: ${recordedName ?? "nothing"})`];
  });
}

// Migrators skip ids up to the highest recorded; reject collisions that would skip V2 schema.
const assertV2MigrationsCanRun = Effect.fn("assertV2MigrationsCanRun")(function* (
  throughId?: number,
) {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (tables.length === 0) return;
  const recorded = yield* sql<{
    readonly migration_id: number;
    readonly name: string;
  }>`SELECT migration_id, name FROM effect_sql_migrations`;
  const skipped = skippedV2Migrations(
    recorded.map((row) => ({ id: row.migration_id, name: row.name })),
    throughId,
  );
  const latestRecordedId = Math.max(0, ...recorded.map((row) => row.migration_id));
  if (skipped.length === 0) return;
  return yield* new Migrator.MigrationError({
    kind: "BadState",
    message: `This database's migration history would skip required schema migrations: ${skipped.join(", ")}. The migrator skips every id up to the highest recorded id (${latestRecordedId}), regardless of name. It was probably written by a different build. Start the build that wrote it, or report this migration history so an upgrade path can be added.`,
  });
});

const latestMigrationId = Math.max(...migrationEntries.map(([id]) => id));

// Mirrors the Migrator, which runs only ids above the highest recorded, plus the V2-preview reconciliation.
export const hasPendingMigrations = Effect.fn("hasPendingMigrations")(function* () {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (tables.length === 0) return true;
  const rows = yield* sql<{ readonly latestId: number | null; readonly previewRows: number }>`
    SELECT
      MAX(migration_id) AS latestId,
      SUM(name = 'OrchestrationV2' AND migration_id IN (53, 54)) AS previewRows
    FROM effect_sql_migrations
  `;
  const row = rows[0];
  return (row?.latestId ?? 0) < latestMigrationId || (row?.previewRows ?? 0) > 0;
});

const run = Migrator.make({});

export interface RunMigrationsOptions {
  readonly toMigrationInclusive?: number | undefined;
}

export const runMigrations = Effect.fn("runMigrations")(function* ({
  toMigrationInclusive,
}: RunMigrationsOptions = {}) {
  const progress = yield* Effect.serviceOption(DatabaseMigrationProgress.DatabaseMigrationProgress);
  // The desktop waits past its readiness budget until the finished line follows this one.
  const hasPending = yield* hasPendingMigrations();
  if (hasPending) yield* Effect.log(DATABASE_MIGRATIONS_STARTED_MESSAGE);
  const includesV2 =
    toMigrationInclusive === undefined || toMigrationInclusive >= FIRST_V2_MIGRATION_ID;
  // The reconcile takes the write lock; CLI startup must not contend with the server for a no-op.
  const previewMigrations = includesV2 && hasPending ? yield* reconcileV2PreviewMigration() : [];
  if (includesV2) {
    yield* assertV2MigrationsCanRun(toMigrationInclusive);
  }
  const sql = yield* SqlClient.SqlClient;
  const ledger = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  const [latest] =
    ledger.length === 0
      ? []
      : yield* sql<{
          readonly id: number | null;
        }>`SELECT MAX(migration_id) AS id FROM effect_sql_migrations`;
  const latestRecordedId = latest?.id ?? 0;
  const pending = migrationEntries.filter(
    ([id]) =>
      id > latestRecordedId && (toMigrationInclusive === undefined || id <= toMigrationInclusive),
  );
  // One transaction per migration: an index build on a large database can take minutes, and a
  // restart then resumes after the last finished migration instead of rolling all of them back.
  const executedMigrations: Array<readonly [id: number, name: string]> = [...previewMigrations];
  yield* Effect.gen(function* () {
    for (const [index, [id, name]] of pending.entries()) {
      if (Option.isSome(progress)) {
        yield* Ref.set(progress.value.current, { current: index + 1, total: pending.length });
      }
      if (latestRecordedId > 0) {
        yield* Effect.log(
          `${DATABASE_MIGRATION_PROGRESS_MESSAGE} (${index + 1} of ${pending.length})`,
        ).pipe(
          Effect.annotateLogs({
            migration: `${id}_${name}`,
            progress: `${index + 1} of ${pending.length}`,
          }),
        );
      }
      executedMigrations.push(...(yield* run({ loader: makeMigrationLoader(id) })));
    }
  }).pipe(
    Effect.ensuring(Option.isSome(progress) ? Ref.set(progress.value.current, null) : Effect.void),
  );
  const migrations = executedMigrations.map(([id, name]) => `${id}_${name}`);
  yield* migrations.length === 0
    ? Effect.logDebug("Database schema is current")
    : Effect.log(DATABASE_MIGRATIONS_FINISHED_MESSAGE).pipe(Effect.annotateLogs({ migrations }));

  const recorded = yield* sql<{
    readonly migration_id: number;
    readonly name: string;
  }>`SELECT migration_id, name FROM effect_sql_migrations`;
  const manifestNames = new Map<number, string>(migrationEntries.map(([id, name]) => [id, name]));
  const divergent = recorded.flatMap((row) => {
    const expected = manifestNames.get(row.migration_id);
    if (expected === undefined) {
      return [`${row.migration_id}:${row.name} (unknown to this build)`];
    }
    return expected === row.name
      ? []
      : [`${row.migration_id}:${row.name} (this build: ${expected})`];
  });
  if (divergent.length > 0) {
    yield* Effect.logWarning(
      "Database migration history diverges from this build; recorded migration ids are skipped, not reconciled by name.",
    ).pipe(Effect.annotateLogs({ divergent }));
  }
  return executedMigrations;
});
