import { APP_REVIEW_STATUS_LABELS, isDomReplayRecording } from "@t3tools/client-runtime/app-review";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import {
  APP_REVIEW_RECORDING_EVIDENCE_ID,
  type AppReviewCheck,
  type AppReviewDocument,
  type AppReviewId,
  type AppReviewRecord,
  type AppReviewScreenshotEvidence,
  type AppReviewTestRecording,
  type AppReviewTestResult,
  type AssetResource,
  type EnvironmentId,
} from "@t3tools/contracts";
import { domReplayUrl } from "@t3tools/shared/filePreview";
import { fileBasename } from "@t3tools/shared/path";
import { msg, part, plural } from "gt-i18n";
import { type ReactNode, useState } from "react";
import { Platform } from "nitro-ui-core";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Image, Text, View } from "nitro-ui-renderer";

import { useFormattingLocale, useMessages } from "../../i18n/messages.ts";
import { openUrl } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import { useThreadAppReviews } from "../../state/appReview.ts";
import { refreshAssetUrl, useAssetUrlState, useImageAssetUrlState } from "../../state/assets.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { useAppearanceTypography } from "../../ui/fonts.ts";
import { GroupedSection } from "../../ui/Grouped.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { OpenLink } from "../../ui/OpenLink.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { imageLoaderFor } from "../../ui/RemoteImage.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useTextRoles } from "../../ui/typography.ts";
import { alert } from "../../ui/uikit.ts";
import { openImagePreview } from "../files/openImagePreview.ts";
import { VideoFilePreview } from "../files/VideoFilePreview.tsx";
import { ListMessage } from "../forge/ForgeUI.tsx";
import {
  CHECK_STATUS_LABELS,
  checkStatusColor,
  reviewStatusIcon,
  SEVERITY_LABELS,
  severityColor,
} from "./appReviewPresentation.ts";

type ReplaySource = DetailRoutes["AppReviewReplay"]["source"];
type OpenReplay = (title: string, source: ReplaySource) => void;

const SECTION_GAP = 24;
const CARD_RADIUS = Platform.OS === "android" ? 28 : 24;
const SCREENSHOT_HEIGHT = 110;
const SCREENSHOTS_PER_ROW = 2;

/** apps/mobile's AppReviewDocumentScreen: one review's verdict, evidence, checks and findings. */
export function ThreadAppReviewDocumentScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const { environmentId, threadId, reviewId } = useRoute()
    .params as DetailRoutes["ThreadAppReviewDocument"];
  const { data, error } = useThreadAppReviews({ environmentId, threadId });
  const record = data?.find((candidate) => candidate.id === reviewId);
  const [openResult, setOpenResult] = useState<string | null>(null);
  const openReplay: OpenReplay = (title, source) =>
    navigation.push("AppReviewReplay", { environmentId, title, source });

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{
          text: record?.document.brief || m(msg("App Review")),
          ...(record === undefined ? {} : { subtitle: m(APP_REVIEW_STATUS_LABELS[record.status]) }),
        }}
      />
      {/* Lazy, and one block per recording and screenshot row: a run can hold hundreds. */}
      <ScrollPage lazy paddingBottom={SECTION_GAP} paddingHorizontal={16}>
        {record === undefined ? (
          <ListMessage
            key="message"
            icon={
              error !== null && data === null
                ? "exclamationmark.triangle"
                : data === null
                  ? "ellipsis"
                  : "checkmark.circle"
            }
            title={
              data !== null
                ? m(msg("This review is no longer available."))
                : error !== null
                  ? m(msg("Couldn't load the App Reviews"))
                  : m(msg("Loading App Reviews…"))
            }
            {...(data === null && error !== null ? { detail: error } : {})}
          />
        ) : (
          documentBlocks({ record, environmentId, openResult, setOpenResult, openReplay })
        )}
      </ScrollPage>
    </View>
  );
}

function documentBlocks(props: {
  readonly record: AppReviewRecord;
  readonly environmentId: EnvironmentId;
  readonly openResult: string | null;
  readonly setOpenResult: (key: string | null) => void;
  readonly openReplay: OpenReplay;
}): ReactNode[] {
  const { record, environmentId, openReplay } = props;
  const { document, evidence } = record;
  const tests = evidence.tests ?? [];
  const showsBrowserEvidence =
    record.appReviewScope !== "e2e" ||
    evidence.recording.status !== "not-started" ||
    evidence.screenshots.length > 0;

  return [
    <Verdict key="verdict" record={record} />,
    ...(tests.length === 0
      ? []
      : [
          <TestsTitle key="tests" />,
          ...tests.flatMap((result, index) => {
            const key = `${index}:${result.completedAt}`;
            const recordings = result.recordings ?? [];
            const open = props.openResult === key && recordings.length > 0;
            const lastResult = index === tests.length - 1;
            return [
              <TestResult
                key={`test:${key}`}
                result={result}
                open={open}
                first={index === 0}
                last={lastResult && !open}
                onToggle={() => props.setOpenResult(open ? null : key)}
              />,
              ...(open
                ? recordings.map((recording, position) => (
                    <TestRecording
                      key={`recording:${key}:${recording.id}`}
                      recording={recording}
                      last={lastResult && position === recordings.length - 1}
                      onPlay={() =>
                        openReplay(recording.label, {
                          resource: {
                            _tag: "app-review-test-recording",
                            reviewId: record.id,
                            recordingId: recording.id,
                          },
                        })
                      }
                    />
                  ))
                : []),
            ];
          }),
        ]),
    ...(showsBrowserEvidence
      ? [
          <BrowserRecording
            key="recording"
            record={record}
            environmentId={environmentId}
            openReplay={openReplay}
          />,
          ...screenshotBlocks(record.id, evidence.screenshots, environmentId),
        ]
      : []),
    <Checks key="checks" checks={document.checks} openReplay={openReplay} />,
    <Findings key="findings" findings={document.findings} />,
    <Questions key="questions" questions={document.questions} />,
    <NextSteps key="next-steps" nextSteps={document.nextSteps} />,
  ];
}

/** A titled card; its rows are separated, and stay together in one list cell. */
function Section(props: { readonly title: string; readonly rows: ReadonlyArray<ReactNode> }) {
  const theme = useTheme();
  return (
    <View layout={{ paddingTop: SECTION_GAP }}>
      <GroupedSection title={props.title}>
        {props.rows.map((row, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- an agent's lists have no ids of their own and never reorder
          <View key={index}>
            {index === 0 ? null : (
              <View
                layout={{ height: 1, marginLeft: 16 }}
                style={{ background: theme.separator }}
              />
            )}
            <View
              layout={{
                gap: 6,
                paddingLeft: 16,
                paddingRight: 16,
                paddingTop: 12,
                paddingBottom: 12,
              }}
            >
              {row}
            </View>
          </View>
        ))}
      </GroupedSection>
    </View>
  );
}

function Body(props: {
  readonly children: string;
  readonly tone?: "foreground" | "muted" | "danger";
  readonly small?: boolean;
}) {
  const theme = useTheme();
  const size = useTextRoles();
  return (
    <Text
      fontSize={size(props.small ? "caption" : "footnote")}
      color={theme[props.tone ?? "foreground"]}
      numberOfLines={0}
    >
      {props.children}
    </Text>
  );
}

/** A row's title with its status at the trailing edge. */
function Heading(props: {
  readonly title: string;
  readonly label: string;
  readonly color: string;
  readonly mono?: boolean;
}) {
  const theme = useTheme();
  const size = useTextRoles();
  const { monoFont } = useAppearanceTypography();
  return (
    <View layout={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
      <Text
        fontSize={size(props.mono ? "caption" : "footnote")}
        fontWeight={props.mono ? "regular" : "medium"}
        color={theme.foreground}
        numberOfLines={0}
        {...(props.mono && monoFont !== undefined ? { font: monoFont } : {})}
        layout={{ flex: 1, minWidth: 0 }}
      >
        {props.title}
      </Text>
      <Text fontSize={size("caption")} fontWeight="medium" color={props.color}>
        {props.label}
      </Text>
    </View>
  );
}

function Verdict(props: { readonly record: AppReviewRecord }) {
  const theme = useTheme();
  const m = useMessages();
  const size = useTextRoles();
  const { document, status } = props.record;
  const { icon, color } = reviewStatusIcon(theme, status);
  return (
    <Section
      title={m(msg({ context: "App Review section" })`Verdict`)}
      rows={[
        <View key="verdict" layout={{ gap: 8 }}>
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Icon name={icon} size={18} color={color} />
            <Text fontSize={size("footnote")} fontWeight="medium" color={theme.foreground}>
              {m(APP_REVIEW_STATUS_LABELS[status])}
            </Text>
            <Text fontSize={size("footnote")} color={theme.muted} layout={{ flexShrink: 1 }}>
              {m(msg`Verdict: ${{ verdict: m(APP_REVIEW_STATUS_LABELS[document.verdict]) }}`)}
            </Text>
          </View>
          {document.brief ? (
            <Body small tone="muted">
              {document.brief}
            </Body>
          ) : null}
          {document.summary ? (
            <Body>{document.summary}</Body>
          ) : (
            <Body tone="muted">{m(msg("Review document is pending."))}</Body>
          )}
        </View>,
      ]}
    />
  );
}

function CardTitle(props: { readonly title: string }) {
  const theme = useTheme();
  const size = useTextRoles();
  return (
    <Text
      fontSize={size("footnote")}
      fontWeight="medium"
      color={theme.muted}
      layout={{ paddingTop: SECTION_GAP, paddingBottom: 8, paddingLeft: 8 }}
    >
      {props.title}
    </Text>
  );
}

/** One list cell of a card that spans many: the first and last round its corners. */
function CardPiece(props: {
  readonly first?: boolean;
  readonly last: boolean;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View
      layout={{ overflow: "hidden" }}
      style={{
        background: theme.groupedCard,
        cornerRadius: props.first || props.last ? CARD_RADIUS : 0,
        maskedCorners: [
          ...(props.first ? (["topLeft", "topRight"] as const) : []),
          ...(props.last ? (["bottomLeft", "bottomRight"] as const) : []),
        ],
      }}
    >
      {props.first ? null : (
        <View layout={{ height: 1, marginLeft: 16 }} style={{ background: theme.separator }} />
      )}
      {props.children}
    </View>
  );
}

function TestsTitle() {
  const m = useMessages();
  return <CardTitle title={m(msg("End-to-end tests"))} />;
}

function TestResult(props: {
  readonly result: AppReviewTestResult;
  readonly open: boolean;
  readonly first: boolean;
  readonly last: boolean;
  readonly onToggle: () => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const size = useTextRoles();
  const { result } = props;
  const count = result.recordings?.length ?? 0;
  const padding = { paddingLeft: 16, paddingRight: 16, paddingTop: 12, paddingBottom: 12, gap: 8 };
  const heading = (
    <Heading
      mono
      title={result.executedCommand}
      label={m(CHECK_STATUS_LABELS[result.status])}
      color={checkStatusColor(theme, result.status)}
    />
  );
  return (
    <CardPiece first={props.first} last={props.last}>
      {count === 0 ? (
        <View layout={padding}>
          {heading}
          <Body small tone="muted">
            {m(msg("This command recorded no tests."))}
          </Body>
        </View>
      ) : (
        <Pressable onPress={props.onToggle} layout={padding}>
          {heading}
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon
              name={props.open ? "chevron.down" : "chevron.right"}
              size={12}
              color={theme.chevron}
            />
            <Text fontSize={size("caption")} color={theme.muted}>
              {m(
                msg`${plural({ count }, { one: part`${{ count }} recorded test`, other: part`${{ count }} recorded tests` })}`,
              )}
            </Text>
          </View>
        </Pressable>
      )}
    </CardPiece>
  );
}

function TestRecording(props: {
  readonly recording: AppReviewTestRecording;
  readonly last: boolean;
  readonly onPlay: () => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const locale = useFormattingLocale();
  const size = useTextRoles();
  return (
    <CardPiece last={props.last}>
      <Pressable
        onPress={props.onPlay}
        layout={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          minHeight: 44,
          paddingLeft: 24,
          paddingRight: 16,
          paddingTop: 8,
          paddingBottom: 8,
        }}
      >
        <Icon name="play.fill" size={12} color={theme.primaryText} />
        <Text
          fontSize={size("label")}
          color={theme.foreground}
          numberOfLines={2}
          layout={{ flex: 1, minWidth: 0 }}
        >
          {props.recording.label}
        </Text>
        <Text fontSize={size("caption")} color={theme.muted}>
          {formatAttachmentSize(props.recording.sizeBytes, m, locale)}
        </Text>
      </Pressable>
    </CardPiece>
  );
}

function PlayLink(props: { readonly label: string; readonly onPress: () => void }) {
  const theme = useTheme();
  const size = useTextRoles();
  return (
    <Pressable
      onPress={props.onPress}
      layout={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 }}
    >
      <Icon name="play.fill" size={13} color={theme.primaryText} />
      <Text fontSize={size("footnote")} fontWeight="medium" color={theme.primaryText}>
        {props.label}
      </Text>
    </Pressable>
  );
}

function BrowserRecording(props: {
  readonly record: AppReviewRecord;
  readonly environmentId: EnvironmentId;
  readonly openReplay: OpenReplay;
}) {
  const m = useMessages();
  const locale = useFormattingLocale();
  const { recording } = props.record.evidence;
  const title = m(msg({ context: "App Review section, a screen recording" })`Recording`);
  const resource: AssetResource = {
    _tag: "app-review-evidence",
    reviewId: props.record.id,
    evidenceId: APP_REVIEW_RECORDING_EVIDENCE_ID,
  };
  return (
    <Section
      title={title}
      rows={[
        <View key="recording" layout={{ gap: 8 }}>
          {recording.status !== "saved" ? (
            <Body tone="muted">
              {recording.status === "recording"
                ? m(msg("Recording in progress…"))
                : recording.status === "failed"
                  ? m(msg("Recording failed."))
                  : m(msg("No recording captured yet."))}
            </Body>
          ) : isDomReplayRecording(recording.mimeType) ? (
            <PlayLink
              label={m(msg("Play recording"))}
              onPress={() => props.openReplay(title, { resource })}
            />
          ) : (
            <VideoRecording
              environmentId={props.environmentId}
              resource={resource}
              name={recording.path === null ? "recording.webm" : fileBasename(recording.path)}
              mimeType={recording.mimeType ?? "video/webm"}
            />
          )}
          {recording.sizeBytes === null ? null : (
            <Body small tone="muted">
              {formatAttachmentSize(recording.sizeBytes, m, locale)}
            </Body>
          )}
          {recording.error ? <Body tone="danger">{recording.error}</Body> : null}
        </View>,
      ]}
    />
  );
}

function VideoRecording(props: {
  readonly environmentId: EnvironmentId;
  readonly resource: AssetResource;
  readonly name: string;
  readonly mimeType: string;
}) {
  const theme = useTheme();
  const m = useMessages();
  const size = useTextRoles();
  const asset = useAssetUrlState(props.environmentId, props.resource);
  const unavailable = m(msg("The file could not be loaded. Reconnect and try again."));
  // iOS plays no WebM, which Chromium records, so the browser stays one tap away.
  const openInBrowser = () =>
    void refreshAssetUrl(props.environmentId, props.resource).then((url) =>
      url === null ? alert(m(msg("Couldn't load the recording")), unavailable) : openUrl(url),
    );
  return (
    <>
      {asset._tag === "Failure" ? (
        <Body tone="muted">{unavailable}</Body>
      ) : (
        <VideoFilePreview
          inline
          url={asset._tag === "Success" ? asset.url : null}
          media={{ name: props.name, mimeType: props.mimeType }}
        />
      )}
      <Pressable onPress={openInBrowser} layout={{ minHeight: 32, justifyContent: "center" }}>
        <Text fontSize={size("footnote")} fontWeight="medium" color={theme.primaryText}>
          {Platform.OS === "android" ? m(msg("Open in Browser")) : m(msg("Open in Safari"))}
        </Text>
      </Pressable>
    </>
  );
}

function screenshotBlocks(
  reviewId: AppReviewId,
  screenshots: ReadonlyArray<AppReviewScreenshotEvidence>,
  environmentId: EnvironmentId,
): ReactNode[] {
  if (screenshots.length === 0) return [<NoScreenshots key="screenshots" />];
  const rows: ReactNode[] = [<ScreenshotsTitle key="screenshots" />];
  for (let start = 0; start < screenshots.length; start += SCREENSHOTS_PER_ROW) {
    rows.push(
      <ScreenshotRow
        key={`screenshots:${start}`}
        reviewId={reviewId}
        environmentId={environmentId}
        screenshots={screenshots}
        start={start}
      />,
    );
  }
  return rows;
}

function ScreenshotsTitle() {
  const m = useMessages();
  return <CardTitle title={m(msg("Screenshots"))} />;
}

function NoScreenshots() {
  const m = useMessages();
  return (
    <Section
      title={m(msg("Screenshots"))}
      rows={[
        <Body key="none" tone="muted">
          {m(msg("No screenshots captured."))}
        </Body>,
      ]}
    />
  );
}

function screenshotResource(reviewId: AppReviewId, screenshot: AppReviewScreenshotEvidence) {
  return { _tag: "app-review-evidence", reviewId, evidenceId: screenshot.id } as const;
}

function ScreenshotRow(props: {
  readonly reviewId: AppReviewId;
  readonly environmentId: EnvironmentId;
  readonly screenshots: ReadonlyArray<AppReviewScreenshotEvidence>;
  readonly start: number;
}) {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const { environmentId, reviewId, screenshots, start } = props;
  const shown = screenshots.slice(start, start + SCREENSHOTS_PER_ROW);
  return (
    <View layout={{ flexDirection: "row", gap: 12, paddingBottom: 12 }}>
      {shown.map((screenshot, offset) => (
        <View key={screenshot.id} layout={{ flex: 1, minWidth: 0 }}>
          <ScreenshotTile
            environmentId={environmentId}
            resource={screenshotResource(reviewId, screenshot)}
            screenshot={screenshot}
            onPress={() =>
              openImagePreview(navigation, {
                environmentId,
                title: screenshot.caption || screenshot.id,
                items: screenshots.map((item) => ({
                  title: item.caption || item.id,
                  resource: screenshotResource(reviewId, item),
                })),
                initialIndex: start + offset,
              })
            }
          />
        </View>
      ))}
      {shown.length < SCREENSHOTS_PER_ROW ? <View layout={{ flex: 1, minWidth: 0 }} /> : null}
    </View>
  );
}

function ScreenshotTile(props: {
  readonly environmentId: EnvironmentId;
  readonly resource: AssetResource;
  readonly screenshot: AppReviewScreenshotEvidence;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const size = useTextRoles();
  const asset = useImageAssetUrlState(props.environmentId, props.resource);
  const { id, caption } = props.screenshot;
  const frame = { background: "#000000", cornerRadius: 12 };
  return (
    <Pressable onPress={props.onPress} layout={{ gap: 4 }}>
      {asset._tag === "Success" ? (
        <Image
          image={imageLoaderFor(asset.url)}
          resizeMode="contain"
          layout={{ height: SCREENSHOT_HEIGHT, overflow: "hidden" }}
          style={frame}
        />
      ) : (
        <View
          layout={{ height: SCREENSHOT_HEIGHT, alignItems: "center", justifyContent: "center" }}
          style={frame}
        >
          {asset._tag === "Failure" ? (
            <Text fontSize={size("caption")} color="rgba(255, 255, 255, 0.7)">
              {m(msg("Image unavailable"))}
            </Text>
          ) : (
            <ActivityIndicator />
          )}
        </View>
      )}
      <Text fontSize={size("caption")} color={theme.muted} numberOfLines={1} iosRenderer="label">
        {caption ? `${id} · ${caption}` : id}
      </Text>
    </Pressable>
  );
}

function Checks(props: {
  readonly checks: ReadonlyArray<AppReviewCheck>;
  readonly openReplay: OpenReplay;
}) {
  const theme = useTheme();
  const m = useMessages();
  return (
    <Section
      title={m(msg({ context: "App Review section" })`Checks`)}
      rows={
        props.checks.length === 0
          ? [
              <Body key="none" tone="muted">
                {m(msg("No checks recorded."))}
              </Body>,
            ]
          : props.checks.map((check) => (
              <View key={check.id} layout={{ gap: 6 }}>
                <Heading
                  title={check.label}
                  label={m(CHECK_STATUS_LABELS[check.status])}
                  color={checkStatusColor(theme, check.status)}
                />
                {check.notes ? <Body tone="muted">{check.notes}</Body> : null}
                {check.replayUrl === undefined ? null : (
                  <CheckReplay check={check} url={check.replayUrl} openReplay={props.openReplay} />
                )}
              </View>
            ))
      }
    />
  );
}

function CheckReplay(props: {
  readonly check: AppReviewCheck;
  readonly url: string;
  readonly openReplay: OpenReplay;
}) {
  const m = useMessages();
  const { check, url } = props;
  return isDomReplayRecording(check.replayMimeType) && domReplayUrl(url) !== null ? (
    <PlayLink
      label={m(msg("Play recording"))}
      onPress={() => props.openReplay(check.label, { url })}
    />
  ) : (
    <OpenLink url={url} label={m(msg("Open web replay"))} />
  );
}

function Findings(props: { readonly findings: AppReviewDocument["findings"] }) {
  const theme = useTheme();
  const m = useMessages();
  return (
    <Section
      title={m(msg({ context: "App Review section" })`Findings`)}
      rows={
        props.findings.length === 0
          ? [
              <Body key="none" tone="muted">
                {m(msg("No findings recorded."))}
              </Body>,
            ]
          : props.findings.map((finding) => (
              <View key={finding.id} layout={{ gap: 6 }}>
                <Heading
                  title={finding.title}
                  label={m(SEVERITY_LABELS[finding.severity])}
                  color={severityColor(theme, finding.severity)}
                />
                {finding.details ? <Body>{finding.details}</Body> : null}
                {finding.reproduction ? <Body tone="muted">{finding.reproduction}</Body> : null}
                {finding.evidenceIds.length > 0 ? (
                  <Body small tone="muted">
                    {m(msg`Evidence: ${{ ids: finding.evidenceIds.join(", ") }}`)}
                  </Body>
                ) : null}
              </View>
            ))
      }
    />
  );
}

function Questions(props: { readonly questions: ReadonlyArray<string> }) {
  const m = useMessages();
  return (
    <TextList
      title={m(msg({ context: "App Review section" })`Questions`)}
      items={props.questions}
    />
  );
}

function NextSteps(props: { readonly nextSteps: ReadonlyArray<string> }) {
  const m = useMessages();
  return (
    <TextList
      title={m(msg({ context: "App Review section" })`Next steps`)}
      items={props.nextSteps}
    />
  );
}

function TextList(props: { readonly title: string; readonly items: ReadonlyArray<string> }) {
  const m = useMessages();
  return (
    <Section
      title={props.title}
      rows={
        props.items.length === 0
          ? [
              <Body key="none" tone="muted">
                {m(msg({ context: "an empty App Review section" })`None`)}
              </Body>,
            ]
          : props.items.map((item) => <Body key={item}>{item}</Body>)
      }
    />
  );
}
