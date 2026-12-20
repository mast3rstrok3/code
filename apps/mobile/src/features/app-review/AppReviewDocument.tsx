import { LegendList } from "@legendapp/list/react-native";
import { useNavigation } from "@react-navigation/native";
import { APP_REVIEW_STATUS_LABELS, isDomReplayRecording } from "@t3tools/client-runtime/app-review";
import {
  APP_REVIEW_RECORDING_EVIDENCE_ID,
  type AppReviewCheck,
  type AppReviewRecord,
  type AppReviewScreenshotEvidence,
  type AppReviewTestRecording,
  type AppReviewTestResult,
  type AssetResource,
  type EnvironmentId,
} from "@t3tools/contracts";
import { domReplayUrl } from "@t3tools/shared/filePreview";
import { Image } from "expo-image";
import { part, plural, select, useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";

import type { FilePreviewItem, FilePreviewSource } from "../../components/ui/FilePreviewModal";
import { FilePreviewModal } from "../../components/ui/FilePreviewModal";
import { MediaVideoPlayer } from "../../components/MediaVideoPlayer";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { cn } from "../../lib/cn";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { useAssetUrlState, useRefreshAssetUrl } from "../../state/assets";
import {
  CHECK_STATUS_LABELS,
  RECORDING_STATUS_LABELS,
  SEVERITY_LABELS,
  TEST_STATUS_LABELS,
} from "./appReviewLabels";
import { appReviewRecordStyle } from "./appReviewStatusStyle";

const SEVERITY_CLASS = {
  blocker: "text-danger-foreground",
  major: "text-warning-foreground",
  minor: "text-foreground",
  note: "text-foreground-muted",
} as const;

function useOpenExternal() {
  const gt = useGT();
  return (url: string) => {
    void tryOpenExternalUrl(url, "app-review").then((opened) => {
      if (!opened) Dialog.alert(gt`Unable to open`, gt`The link could not be opened.`);
    });
  };
}

function megabytes(sizeBytes: number) {
  return (sizeBytes / (1024 * 1024)).toFixed(1);
}

function SectionTitle(props: { readonly title: string; readonly trailing?: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between gap-3 px-1">
      <Text className="text-2xs font-t3-bold uppercase tracking-[1px] text-foreground-muted">
        {props.title}
      </Text>
      {props.trailing}
    </View>
  );
}

function Section(props: {
  readonly title: string;
  readonly children: ReactNode;
  readonly trailing?: ReactNode;
}) {
  return (
    <View className="gap-2">
      <SectionTitle title={props.title} trailing={props.trailing} />
      <View className="gap-2 rounded-2xl bg-grouped-card px-4 py-3">{props.children}</View>
    </View>
  );
}

function Muted(props: { readonly children: ReactNode }) {
  return <Text className="text-sm text-foreground-muted">{props.children}</Text>;
}

type TestRow =
  | {
      readonly kind: "command";
      readonly key: string;
      readonly result: AppReviewTestResult;
      readonly expanded: boolean;
      readonly first: boolean;
      readonly last: boolean;
    }
  | {
      readonly kind: "recording";
      readonly key: string;
      readonly recording: AppReviewTestRecording;
      readonly last: boolean;
    };

function testRows(
  results: ReadonlyArray<AppReviewTestResult>,
  openCommand: string | null,
): TestRow[] {
  return results.flatMap((result, index): TestRow[] => {
    const key = `${result.command}:${result.completedAt}`;
    const expanded = key === openCommand;
    const recordings = expanded ? (result.recordings ?? []) : [];
    const lastCommand = index === results.length - 1;
    return [
      {
        kind: "command",
        key,
        result,
        expanded,
        first: index === 0,
        last: lastCommand && recordings.length === 0,
      },
      ...recordings.map((recording, position) => ({
        kind: "recording" as const,
        key: `${key}:${recording.id}`,
        recording,
        last: lastCommand && position === recordings.length - 1,
      })),
    ];
  });
}

/**
 * One review's verdict, evidence, checks, findings, and follow-ups. The tests are the list's rows
 * because one run can record hundreds; everything else sits above and below them.
 */
export function AppReviewRecordDocument(props: {
  readonly record: AppReviewRecord;
  readonly environmentId: EnvironmentId;
  readonly paddingBottom: number;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const { record, environmentId } = props;
  const [openCommand, setOpenCommand] = useState<string | null>(null);
  const tests = record.evidence.tests ?? [];
  const playRecording = (recording: AppReviewTestRecording) =>
    navigation.navigate("AppReviewReplay", {
      environmentId,
      title: recording.label,
      source: {
        kind: "asset",
        resource: {
          _tag: "app-review-test-recording",
          reviewId: record.id,
          recordingId: recording.id,
        },
      },
    });
  return (
    // oxlint-disable-next-line t3code/require-registered-list-scroll -- Sheet content; sheets sit outside workspace columns and keep their own header handling.
    <LegendList
      data={testRows(tests, openCommand)}
      keyExtractor={(row) => row.key}
      getItemType={(row) => row.kind}
      extraData={playRecording}
      renderItem={({ item }) =>
        item.kind === "command" ? (
          <TestCommandRow
            row={item}
            onToggle={() => setOpenCommand(item.expanded ? null : item.key)}
          />
        ) : (
          <TestRecordingRow row={item} onPress={() => playRecording(item.recording)} />
        )
      }
      estimatedItemSize={44}
      recycleItems
      style={{ flex: 1 }}
      contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
      contentContainerStyle={{
        paddingTop: 8,
        paddingHorizontal: 20,
        paddingBottom: props.paddingBottom,
      }}
      ListHeaderComponent={
        <View className="gap-5">
          <VerdictSection record={record} />
          {tests.length > 0 ? (
            <View className="pb-2">
              <SectionTitle title={gt`End-to-end tests`} />
            </View>
          ) : null}
        </View>
      }
      ListFooterComponent={
        <View className="gap-5 pt-5">
          <ReviewDetails record={record} environmentId={environmentId} />
        </View>
      }
    />
  );
}

function TestCommandRow(props: {
  readonly row: Extract<TestRow, { readonly kind: "command" }>;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { result, expanded, first, last } = props.row;
  const count = result.recordings?.length ?? 0;
  return (
    <View
      className={cn(
        "gap-1 bg-grouped-card px-4 pt-3",
        first ? "rounded-t-2xl" : "border-t border-border-subtle",
        last && "rounded-b-2xl",
        count === 0 && "pb-3",
      )}
    >
      <View className="flex-row items-start gap-3">
        <Text selectable className="min-w-0 flex-1 font-mono text-xs text-foreground">
          {result.executedCommand}
        </Text>
        <Text
          className={cn(
            "text-xs",
            result.status === "failed" ? "text-danger-foreground" : "text-foreground-muted",
          )}
        >
          {m(TEST_STATUS_LABELS[result.status])}
        </Text>
      </View>
      {count === 0 ? (
        <Text className="text-xs text-foreground-muted">{gt`This command recorded no tests.`}</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={props.onToggle}
          className="min-h-11 flex-row items-center gap-1.5 active:opacity-70"
        >
          <SymbolView
            name={expanded ? "chevron.down" : "chevron.right"}
            size={11}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
          />
          <Text className="text-xs text-foreground-muted">
            {gt`${plural(
              { count },
              {
                one: part`${{ count }} recorded test`,
                other: part`${{ count }} recorded tests`,
              },
            )}`}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function TestRecordingRow(props: {
  readonly row: Extract<TestRow, { readonly kind: "recording" }>;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { recording, last } = props.row;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`Play recording of ${{ test: recording.label }}`}
      onPress={props.onPress}
      className={cn(
        "min-h-11 flex-row items-center gap-3 bg-grouped-card py-1 pr-4 pl-8 active:opacity-70",
        last && "rounded-b-2xl",
      )}
    >
      <SymbolView
        name="play.fill"
        size={11}
        tintColorClassName="accent-icon-muted"
        type="monochrome"
      />
      <Text numberOfLines={2} className="min-w-0 flex-1 text-xs text-foreground">
        {recording.label}
      </Text>
      <Text className="text-xs tabular-nums text-foreground-muted">
        {gt`${{ size: megabytes(recording.sizeBytes) }} MB`}
      </Text>
    </Pressable>
  );
}

function VerdictSection(props: { readonly record: AppReviewRecord }) {
  const gt = useGT();
  const m = useMessages();
  const { document, status } = props.record;
  return (
    <Section title={gt({ context: "App Review section heading" })`Verdict`}>
      <View className="flex-row items-center gap-2">
        <View className={cn("size-2 rounded-full", appReviewRecordStyle(status).dotClassName)} />
        <Text className="font-t3-medium text-sm text-foreground">
          {m(APP_REVIEW_STATUS_LABELS[status])}
        </Text>
        <Text className="text-sm text-foreground-muted">
          {gt`${select(
            { verdict: document.verdict },
            {
              passed: "Verdict: passed",
              failed: "Verdict: failed",
              other: "Verdict: pending",
            },
          )}`}
        </Text>
      </View>
      {document.brief ? (
        <Text className="text-xs text-foreground-muted">{document.brief}</Text>
      ) : null}
      {document.summary ? (
        <Text selectable className="text-sm text-foreground">
          {document.summary}
        </Text>
      ) : (
        <Muted>{gt`Review document is pending.`}</Muted>
      )}
    </Section>
  );
}

function ReviewDetails(props: {
  readonly record: AppReviewRecord;
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const m = useMessages();
  const { record } = props;
  const { document } = record;
  const recording = record.evidence.recording;
  const screenshots = record.evidence.screenshots;
  const showsBrowserEvidence =
    record.appReviewScope !== "e2e" || recording.status !== "not-started" || screenshots.length > 0;
  return (
    <>
      {showsBrowserEvidence ? (
        <>
          <RecordingSection record={record} environmentId={props.environmentId} />
          <ScreenshotsSection
            reviewId={record.id}
            screenshots={screenshots}
            environmentId={props.environmentId}
          />
        </>
      ) : null}

      <Section title={gt({ context: "App Review section heading" })`Checks`}>
        {document.checks.length === 0 ? <Muted>{gt`No checks recorded.`}</Muted> : null}
        {document.checks.map((check, index) => (
          <View
            key={check.id}
            className={cn("gap-1", index > 0 && "border-t border-border-subtle pt-2")}
          >
            <View className="flex-row items-start gap-3">
              <Text className="min-w-0 flex-1 font-t3-medium text-sm text-foreground">
                {check.label}
              </Text>
              <Text
                className={cn(
                  "text-xs",
                  check.status === "failed" || check.status === "blocked"
                    ? "text-danger-foreground"
                    : "text-foreground-muted",
                )}
              >
                {m(CHECK_STATUS_LABELS[check.status])}
              </Text>
            </View>
            {check.notes ? (
              <Text selectable className="text-sm text-foreground-muted">
                {check.notes}
              </Text>
            ) : null}
            <CheckReplay check={check} environmentId={props.environmentId} />
          </View>
        ))}
      </Section>

      <Section title={gt({ context: "App Review section heading" })`Findings`}>
        {document.findings.length === 0 ? <Muted>{gt`No findings recorded.`}</Muted> : null}
        {document.findings.map((finding, index) => (
          <View
            key={finding.id}
            className={cn("gap-1", index > 0 && "border-t border-border-subtle pt-2")}
          >
            <View className="flex-row items-start gap-3">
              <Text className="min-w-0 flex-1 font-t3-bold text-sm text-foreground">
                {finding.title}
              </Text>
              <Text className={cn("text-xs", SEVERITY_CLASS[finding.severity])}>
                {m(SEVERITY_LABELS[finding.severity])}
              </Text>
            </View>
            {finding.details ? (
              <Text selectable className="text-sm text-foreground">
                {finding.details}
              </Text>
            ) : null}
            {finding.reproduction ? (
              <Text selectable className="text-sm text-foreground-muted">
                {finding.reproduction}
              </Text>
            ) : null}
            {finding.evidenceIds.length > 0 ? (
              <Text className="text-xs text-foreground-muted">
                {gt`Evidence: ${{ evidence: finding.evidenceIds.join(", ") }}`}
              </Text>
            ) : null}
          </View>
        ))}
      </Section>

      <Section title={gt({ context: "App Review section heading" })`Questions`}>
        {document.questions.length === 0 ? <Muted>{gt`None.`}</Muted> : null}
        {document.questions.map((question) => (
          <Text key={question} selectable className="text-sm text-foreground">
            {question}
          </Text>
        ))}
      </Section>

      <Section title={gt({ context: "App Review section heading" })`Next steps`}>
        {document.nextSteps.length === 0 ? <Muted>{gt`None.`}</Muted> : null}
        {document.nextSteps.map((step) => (
          <Text key={step} selectable className="text-sm text-foreground">
            {step}
          </Text>
        ))}
      </Section>
    </>
  );
}

function CheckReplay(props: {
  readonly check: AppReviewCheck;
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const openExternal = useOpenExternal();
  const { label, replayUrl, replayMimeType } = props.check;
  if (!replayUrl) return null;
  const plays = isDomReplayRecording(replayMimeType) && domReplayUrl(replayUrl) !== null;
  return (
    <Pressable
      accessibilityRole={plays ? "button" : "link"}
      accessibilityHint={plays ? undefined : gt`Opens the test runner's replay in the browser`}
      onPress={() =>
        plays
          ? navigation.navigate("AppReviewReplay", {
              environmentId: props.environmentId,
              title: label,
              source: { kind: "url", url: replayUrl },
            })
          : openExternal(replayUrl)
      }
      className="min-h-11 flex-row items-center gap-1.5 self-start active:opacity-70"
    >
      <Text className="text-xs font-t3-medium text-primary-text">
        {plays ? gt`Play replay` : gt`Open web replay`}
      </Text>
      <SymbolView
        name={plays ? "play.fill" : "arrow.up.right"}
        size={11}
        tintColorClassName="accent-primary"
      />
    </Pressable>
  );
}

function RecordingSection(props: {
  readonly record: AppReviewRecord;
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const openExternal = useOpenExternal();
  const recording = props.record.evidence.recording;
  const evidence = {
    _tag: "app-review-evidence",
    reviewId: props.record.id,
    evidenceId: APP_REVIEW_RECORDING_EVIDENCE_ID,
  } satisfies AssetResource;
  const isVideo = recording.status === "saved" && !isDomReplayRecording(recording.mimeType);
  const resource = isVideo ? evidence : null;
  const asset = useAssetUrlState(props.environmentId, resource);
  // Signed URLs last an hour, so playback and opening re-sign rather than
  // trusting a URL minted when the screen opened.
  const refresh = useRefreshAssetUrl(props.environmentId, resource);
  const detail = [
    m(RECORDING_STATUS_LABELS[recording.status]),
    recording.sizeBytes === null ? null : gt`${{ size: megabytes(recording.sizeBytes) }} MB`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Section
      title={gt({ context: "App Review section heading" })`Recording`}
      trailing={<Text className="text-xs text-foreground-muted">{detail}</Text>}
    >
      {isVideo ? (
        <>
          <MediaVideoPlayer
            uri={asset._tag === "Success" ? asset.url : null}
            unavailable={asset._tag === "Failure"}
            resolvePlaybackUri={refresh}
            name={recording.path?.split("/").pop() ?? "recording.webm"}
            thumbnailKey={`app-review-recording:${props.record.id}`}
          />
          <View className="flex-row">
            <Button
              label={gt`Open in browser`}
              tone="text"
              icon="arrow.up.right"
              disabled={asset._tag !== "Success"}
              onPress={() =>
                void refresh().then((url) => {
                  if (url !== null) openExternal(url);
                })
              }
            />
          </View>
        </>
      ) : recording.status === "saved" ? (
        <View className="flex-row">
          <Button
            label={gt`Play recording`}
            icon="play.fill"
            size="compact"
            onPress={() =>
              navigation.navigate("AppReviewReplay", {
                environmentId: props.environmentId,
                title: props.record.document.brief || gt`App Review`,
                source: { kind: "asset", resource: evidence },
              })
            }
          />
        </View>
      ) : (
        <Muted>
          {recording.status === "recording"
            ? gt`Recording in progress…`
            : recording.status === "failed"
              ? gt`Recording failed.`
              : gt`No recording captured yet.`}
        </Muted>
      )}
      {recording.error ? (
        <Text className="text-sm text-danger-foreground">{recording.error}</Text>
      ) : null}
    </Section>
  );
}

function screenshotItem(
  reviewId: AppReviewRecord["id"],
  screenshot: AppReviewScreenshotEvidence,
  environmentId: EnvironmentId,
): FilePreviewItem {
  return {
    kind: "image",
    name: screenshot.caption || screenshot.id,
    mimeType: screenshot.mimeType,
    environmentId,
    resource: { _tag: "app-review-evidence", reviewId, evidenceId: screenshot.id },
  };
}

function ScreenshotsSection(props: {
  readonly reviewId: AppReviewRecord["id"];
  readonly screenshots: readonly AppReviewScreenshotEvidence[];
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const [preview, setPreview] = useState<FilePreviewSource | null>(null);
  const gallery = props.screenshots.map((screenshot) =>
    screenshotItem(props.reviewId, screenshot, props.environmentId),
  );
  return (
    <Section title={gt({ context: "App Review section heading" })`Screenshots`}>
      {props.screenshots.length === 0 ? <Muted>{gt`No screenshots captured.`}</Muted> : null}
      <View className="flex-row flex-wrap gap-3">
        {props.screenshots.map((screenshot, index) => (
          <ScreenshotTile
            key={screenshot.id}
            item={gallery[index]!}
            screenshot={screenshot}
            onPress={() => setPreview({ ...gallery[index]!, gallery })}
          />
        ))}
      </View>
      <FilePreviewModal source={preview} onRequestClose={() => setPreview(null)} />
    </Section>
  );
}

function ScreenshotTile(props: {
  readonly item: FilePreviewItem;
  readonly screenshot: AppReviewScreenshotEvidence;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const asset = useAssetUrlState(
    "environmentId" in props.item ? props.item.environmentId : null,
    "resource" in props.item ? props.item.resource : null,
  );
  const label = props.screenshot.caption
    ? `${props.screenshot.id} · ${props.screenshot.caption}`
    : props.screenshot.id;
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={gt`Expand screenshot ${{ label }}`}
      onPress={props.onPress}
      className="gap-1 active:opacity-70"
      style={{ width: "47%" }}
    >
      <View className="aspect-video w-full items-center justify-center overflow-hidden rounded-xl border border-border-subtle bg-black">
        {asset._tag === "Success" ? (
          <Image
            source={{ uri: asset.url }}
            style={{ width: "100%", height: "100%" }}
            contentFit="contain"
            cachePolicy="memory-disk"
            recyclingKey={label}
          />
        ) : (
          <Text className="text-xs text-white/70">
            {asset._tag === "Failure" ? gt`Unavailable` : gt`Loading…`}
          </Text>
        )}
      </View>
      <Text numberOfLines={1} className="text-xs text-foreground-muted">
        {label}
      </Text>
    </Pressable>
  );
}
