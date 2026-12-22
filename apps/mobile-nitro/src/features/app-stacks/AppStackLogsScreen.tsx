import {
  buildAssociatedStackPodLogsResult,
  buildStackPodLogViews,
  displayStackName,
  formatAllStackPodLogsForClipboard,
  type StackPodLogServiceGroup,
  stackPodLogOwnerLabel,
} from "@t3tools/client-runtime/app-stack-logs";
import {
  APP_STACK_LOG_TAIL_OPTIONS,
  appStackLogListItems,
} from "@t3tools/client-runtime/app-stack-presentation";
import type { AppStackPodLogEntry } from "@t3tools/contracts";
import { msg, part, plural } from "gt-i18n";
import { createContext, useContext, useEffect, useState } from "react";
import { useRoute } from "nitro-ui-navigation";
import {
  List,
  ListDataSource,
  type ListItem,
  type ListRenderers,
  Text,
  View,
} from "nitro-ui-renderer";

import { useFormattingLocale, useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { appStackEnvironment } from "../../state/appStacks.ts";
import { useAppearanceTypography } from "../../ui/fonts.ts";
import { GroupedSection } from "../../ui/Grouped.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useListBottomPadding } from "../../ui/bottomInsets.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { SegmentedControl } from "../../ui/SegmentedControl.tsx";
import { useTheme } from "../../ui/theme.ts";
import { copyText } from "../../ui/uikit.ts";
import { ToggleRow } from "../settings/controls.tsx";
import { useAppStackQuery, useAppStackRefresh } from "./appStackQueries.ts";
import { AppStackNotice, AppStackSpinner } from "./AppStackUI.tsx";

const AUTO_REFRESH_INTERVAL_MS = 5_000;
// A label is one bitmap, so a container's thousands of lines are drawn as separate cells.
const LINES_PER_CELL = 60;

type TailLines = (typeof APP_STACK_LOG_TAIL_OPTIONS)[number];

interface Controls {
  readonly tailLines: TailLines;
  readonly hideEmpty: boolean;
  readonly autoRefresh: boolean;
  readonly setTailLines: (tailLines: TailLines) => void;
  readonly setHideEmpty: (hideEmpty: boolean) => void;
  readonly setAutoRefresh: (autoRefresh: boolean) => void;
  readonly toggleService: (serviceKey: string) => void;
}

const ControlsContext = createContext<Controls | null>(null);

type Rows = {
  controls: object;
  summary: { readonly text: string };
  error: { readonly message: string };
  loading: object;
  message: { readonly text: string };
  service: { readonly group: StackPodLogServiceGroup; readonly collapsed: boolean };
  container: { readonly entry: AppStackPodLogEntry };
  lines: { readonly text: string; readonly last: boolean };
};

const renderers: ListRenderers<Rows> = {
  controls: () => <ControlsRow />,
  summary: ({ item }) => <CenteredText text={item.data.text} />,
  error: ({ item }) => (
    <View layout={{ paddingTop: 12 }}>
      <AppStackNotice tone="danger" message={item.data.message} />
    </View>
  ),
  loading: () => <AppStackSpinner />,
  message: ({ item }) => <CenteredText text={item.data.text} />,
  service: ({ item }) => <ServiceRow {...item.data} />,
  container: ({ item }) => <ContainerRow entry={item.data.entry} />,
  lines: ({ item }) => <LinesRow {...item.data} />,
};

function lineRows(key: string, logs: string): ListItem<Rows>[] {
  const lines = logs.split("\n");
  const rows: ListItem<Rows>[] = [];
  for (let start = 0; start < lines.length; start += LINES_PER_CELL) {
    rows.push({
      type: "lines",
      key: `${key}:${start}`,
      data: {
        text: lines.slice(start, start + LINES_PER_CELL).join("\n"),
        last: start + LINES_PER_CELL >= lines.length,
      },
    });
  }
  return rows;
}

/** A stack's pod logs, grouped by service. */
export function AppStackLogsScreen() {
  const theme = useTheme();
  const m = useMessages();
  const locale = useFormattingLocale();
  const insets = useSafeArea("left", "right");
  const listBottomPadding = useListBottomPadding(24);
  const { environmentId, stackId } = useRoute().params as DetailRoutes["ThreadAppStackLogs"];
  const [tailLines, setTailLines] = useState<TailLines>(300);
  const [search, setSearch] = useState("");
  const [hideEmpty, setHideEmpty] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [rows] = useState(
    () =>
      new ListDataSource<Rows>({
        isContentEqualByType: {
          controls: () => true,
          loading: () => true,
          lines: (left, right) =>
            left.data.text === right.data.text && left.data.last === right.data.last,
        },
      }),
  );

  const stackQuery = useAppStackQuery(
    appStackEnvironment.get({ environmentId, input: { stackId } }),
  );
  const logsQuery = useAppStackQuery(
    appStackEnvironment.getStackPodLogs({ environmentId, input: { stackId, tailLines } }),
  );
  const refresh = () => {
    stackQuery.refresh();
    logsQuery.refresh();
  };
  useAppStackRefresh(logsQuery.refresh, autoRefresh, AUTO_REFRESH_INTERVAL_MS);

  const stack = stackQuery.data;
  const result =
    stack !== null && logsQuery.data !== null
      ? buildAssociatedStackPodLogsResult({
          stack,
          result: logsQuery.data,
          limit: { mode: "tail", tailLines },
        })
      : null;
  const view = buildStackPodLogViews(result?.stacks ?? [], { search, hideEmpty })[0] ?? null;
  const error = logsQuery.error ?? stackQuery.error;

  // The native List owns its rows outside React.
  useEffect(() => {
    const items: ListItem<Rows>[] = [{ type: "controls", key: "controls", data: {} }];
    if (view !== null) {
      const { podCount, containerCount, errorCount } = view;
      const time = new Date(view.stack.fetchedAt).toLocaleTimeString(locale);
      items.push({
        type: "summary",
        key: "summary",
        data: {
          text: [
            m(
              msg`${plural({ count: podCount }, { one: part`${{ count: podCount }} pod`, other: part`${{ count: podCount }} pods` })}`,
            ),
            m(
              msg`${plural({ count: containerCount }, { one: part`${{ count: containerCount }} container`, other: part`${{ count: containerCount }} containers` })}`,
            ),
            errorCount === 0 ? null : m(msg`${{ count: errorCount }} with errors`),
            m(msg`Fetched ${{ time }}`),
          ]
            .filter(Boolean)
            .join(" · "),
        },
      });
    }
    if (error !== null) items.push({ type: "error", key: "error", data: { message: error } });
    // A filter shows every match, so collapsed services open while it is set.
    const searching = search.trim() !== "";
    const listed = appStackLogListItems(
      view?.serviceGroups ?? [],
      searching ? new Set() : collapsed,
    );
    for (const item of listed) {
      if (item.kind === "service") {
        items.push({
          type: "service",
          key: item.key,
          data: { group: item.group, collapsed: item.collapsed },
        });
        continue;
      }
      items.push({ type: "container", key: item.key, data: { entry: item.entry } });
      items.push(
        ...lineRows(item.key, item.entry.logs.trimEnd() || m(msg("No log lines returned."))),
      );
    }
    if (listed.length === 0 && error === null) {
      items.push(
        view === null
          ? { type: "loading", key: "loading", data: {} }
          : {
              type: "message",
              key: "message",
              data: {
                text: searching
                  ? m(msg("No logs match the filter."))
                  : m(msg("No containers returned logs.")),
              },
            },
      );
    }
    rows.replaceData(items);
  }, [collapsed, error, locale, m, rows, search, view]);

  const controls: Controls = {
    tailLines,
    hideEmpty,
    autoRefresh,
    setTailLines,
    setHideEmpty,
    setAutoRefresh,
    toggleService: (serviceKey) =>
      setCollapsed((current) => {
        const next = new Set(current);
        if (!next.delete(serviceKey)) next.add(serviceKey);
        return next;
      }),
  };

  return (
    <ControlsContext.Provider value={controls}>
      <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
        <NavigationBar
          title={{
            text: m(msg({ context: "App Stack pod logs" })`Logs`),
            ...(stack === null ? {} : { subtitle: displayStackName(stack) }),
          }}
          search={{
            placeholder: m(msg("Filter pods, containers, lines")),
            onChange: setSearch,
            debounceMs: 200,
          }}
          actions={{
            items: [
              ...(result === null
                ? []
                : [{ id: "copy", title: m(msg("Copy all logs")), systemImage: "doc.on.doc" }]),
              { id: "refresh", title: m(msg("Refresh logs")), systemImage: "arrow.clockwise" },
            ],
            onSelect: (id) => {
              if (id === "refresh") refresh();
              else if (result !== null) copyText(formatAllStackPodLogsForClipboard({ result }));
            },
          }}
        />
        <List
          dataSource={rows}
          renderers={renderers}
          estimatedItemSize={80}
          contentPadding={{
            left: insets.left + 16,
            right: insets.right + 16,
            top: 12,
            bottom: listBottomPadding,
          }}
          refreshControl={{ refreshing: false, onRefresh: refresh }}
          layout={{ flex: 1 }}
        />
      </View>
    </ControlsContext.Provider>
  );
}

function ControlsRow() {
  const m = useMessages();
  const controls = useContext(ControlsContext);
  if (controls === null) return null;
  return (
    <View layout={{ gap: 12 }}>
      <SegmentedControl
        compact
        options={APP_STACK_LOG_TAIL_OPTIONS.map((value) => ({
          value,
          label: value >= 1000 ? `${value / 1000}k` : String(value),
        }))}
        selected={controls.tailLines}
        onSelect={controls.setTailLines}
      />
      <GroupedSection>
        <ToggleRow
          title={m(msg("Hide empty containers"))}
          value={controls.hideEmpty}
          onChange={controls.setHideEmpty}
        />
        <ToggleRow
          title={m(msg("Auto-refresh"))}
          description={m(msg("Every 5 seconds while open"))}
          value={controls.autoRefresh}
          onChange={controls.setAutoRefresh}
        />
      </GroupedSection>
    </View>
  );
}

function CenteredText(props: { readonly text: string }) {
  const theme = useTheme();
  return (
    <Text
      fontSize={14}
      color={theme.muted}
      numberOfLines={0}
      textAlign="center"
      layout={{ paddingTop: 12, paddingBottom: 4 }}
    >
      {props.text}
    </Text>
  );
}

function ServiceRow(props: Rows["service"]) {
  const theme = useTheme();
  const m = useMessages();
  const controls = useContext(ControlsContext);
  const { group } = props;
  return (
    <Pressable
      onPress={() => controls?.toggleService(group.serviceKey)}
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingLeft: 4,
        paddingRight: 4,
        paddingTop: 18,
        paddingBottom: 8,
      }}
    >
      <Icon
        name={props.collapsed ? "chevron.right" : "chevron.down"}
        size={13}
        color={theme.secondary}
      />
      <Text
        fontSize={15}
        fontWeight="medium"
        color={theme.secondary}
        numberOfLines={1}
        layout={{ flex: 1 }}
      >
        {group.serviceName}
      </Text>
      <Text fontSize={14} color={group.errorCount > 0 ? theme.danger : theme.muted}>
        {group.errorCount > 0
          ? m(
              msg`${plural({ count: group.errorCount }, { one: part`${{ count: group.errorCount }} error`, other: part`${{ count: group.errorCount }} errors` })}`,
            )
          : String(group.entryCount)}
      </Text>
    </Pressable>
  );
}

function ContainerRow(props: { readonly entry: AppStackPodLogEntry }) {
  const theme = useTheme();
  const m = useMessages();
  const { entry } = props;
  const { restartCount } = entry;
  const meta = [
    entry.phase,
    entry.ready
      ? m(msg({ context: "container readiness" })`ready`)
      : m(msg({ context: "container readiness" })`not ready`),
    m(
      msg`${plural({ count: restartCount }, { one: part`${{ count: restartCount }} restart`, other: part`${{ count: restartCount }} restarts` })}`,
    ),
    entry.state,
    stackPodLogOwnerLabel(entry),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <View layout={{ gap: 3, paddingLeft: 4, paddingRight: 4, paddingTop: 10, paddingBottom: 8 }}>
      <Text fontSize={14} fontWeight="medium" color={theme.foreground} numberOfLines={0}>
        {`${entry.podName} / ${entry.containerName}`}
      </Text>
      <Text fontSize={12} color={theme.muted} numberOfLines={0}>
        {meta}
      </Text>
      {entry.error ? (
        <Text fontSize={12} color={theme.danger} numberOfLines={0}>
          {entry.error}
        </Text>
      ) : null}
    </View>
  );
}

function LinesRow(props: Rows["lines"]) {
  const theme = useTheme();
  const { monoFont } = useAppearanceTypography();
  return (
    <View
      layout={{
        paddingLeft: 10,
        paddingRight: 10,
        paddingTop: 4,
        paddingBottom: props.last ? 8 : 0,
      }}
      style={{ background: theme.groupedCard }}
    >
      <Text
        fontSize={12}
        lineHeight={17}
        color={theme.foreground}
        numberOfLines={0}
        {...(monoFont === undefined ? {} : { font: monoFont })}
      >
        {props.text}
      </Text>
    </View>
  );
}
