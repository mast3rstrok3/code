import { LegendList } from "@legendapp/list/react-native";
import type { StaticScreenProps } from "@react-navigation/native";
import { previewForPod } from "@t3tools/client-runtime/app-stack-panel";
import {
  buildAssociatedStackPodLogsResult,
  buildStackPodLogViews,
  displayStackName,
  formatAllStackPodLogsForClipboard,
  stackPodLogOwnerLabel,
} from "@t3tools/client-runtime/app-stack-logs";
import {
  APP_STACK_LOG_TAIL_OPTIONS,
  type AppStackLogListItem,
  appStackLogListItems,
} from "@t3tools/client-runtime/app-stack-presentation";
import { EnvironmentId, ThreadId, type AppStackPodLogEntry } from "@t3tools/contracts";
import { part, plural, useGT } from "gt-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform, Pressable, type TextInputInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import * as Dialog from "../../components/ui/Dialog";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { IconButton } from "../../components/ui/IconButton";
import { ListToggleRow } from "../../components/ui/ListToggleRow";
import { Notice } from "../../components/ui/Notice";
import { SearchField } from "../../components/ui/SearchField";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { tryCopyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { appStackEnvironment } from "../../state/appStacks";
import { useEnvironmentQuery } from "../../state/query";
import { AppStackSheetFrame } from "./AppStackSheetFrame";
import { useAppStackActions } from "./useAppStackActions";

const AUTO_REFRESH_INTERVAL_MS = 5_000;
type TailLines = (typeof APP_STACK_LOG_TAIL_OPTIONS)[number];

export function AppStackLogsScreen({
  route,
}: StaticScreenProps<{
  readonly environmentId: string;
  readonly threadId: string;
  readonly stackId: string;
}>) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const environmentId = EnvironmentId.make(route.params.environmentId);
  const stackId = route.params.stackId;
  const [tailLines, setTailLines] = useState<TailLines>(300);
  const [search, setSearch] = useState("");
  const [hideEmpty, setHideEmpty] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const searchRef = useRef<TextInputInstance>(null);

  const stackQuery = useEnvironmentQuery(
    appStackEnvironment.get({ environmentId, input: { stackId } }),
  );
  const logsQuery = useEnvironmentQuery(
    appStackEnvironment.getStackPodLogs({ environmentId, input: { stackId, tailLines } }),
  );
  const stack = stackQuery.data;
  const refreshStack = stackQuery.refresh;
  const refreshLogs = logsQuery.refresh;
  const refresh = useCallback(() => {
    refreshStack();
    refreshLogs();
  }, [refreshLogs, refreshStack]);
  const { openUrl } = useAppStackActions({
    environmentId,
    threadId: ThreadId.make(route.params.threadId),
    onChanged: refresh,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to AppState to refresh on return to the foreground
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshLogs();
    });
    return () => subscription.remove();
  }, [refreshLogs]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes the logs on a timer while auto-refresh is on
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      if (AppState.currentState === "active") refreshLogs();
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [autoRefresh, refreshLogs]);

  const result = useMemo(
    () =>
      stack && logsQuery.data
        ? buildAssociatedStackPodLogsResult({
            stack,
            result: logsQuery.data,
            limit: { mode: "tail", tailLines },
          })
        : null,
    [logsQuery.data, stack, tailLines],
  );
  const view = useMemo(
    () => buildStackPodLogViews(result?.stacks ?? [], { search, hideEmpty })[0] ?? null,
    [hideEmpty, result, search],
  );
  // A search shows every match, so collapsed services open while it is active.
  const searching = search.trim().length > 0;
  const items = appStackLogListItems(view?.serviceGroups ?? [], searching ? new Set() : collapsed);
  const toggleService = (serviceKey: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(serviceKey)) next.delete(serviceKey);
      else next.add(serviceKey);
      return next;
    });
  const podPreviews = new Map(
    stack
      ? (view?.stack.pods ?? []).map((pod) => [pod.name, previewForPod(pod, stack)] as const)
      : [],
  );
  const copyLogs = (text: string) =>
    void tryCopyTextWithHaptic(text, { target: "app stack logs" }).then((copied) => {
      if (!copied) Dialog.alert(gt`Could not copy`, gt`Try again.`);
    });

  const error = logsQuery.error ?? stackQuery.error;
  const loading = result === null && error === null;
  const header = (
    <View className="gap-3 px-2 pb-3">
      <SegmentedControl
        options={APP_STACK_LOG_TAIL_OPTIONS.map((value) => ({
          value,
          label: value >= 1000 ? `${value / 1000}k` : String(value),
          accessibilityLabel: gt`${{ count: value }} lines`,
        }))}
        selected={tailLines}
        onSelect={setTailLines}
        size="compact"
      />
      <View className="flex-row">
        <SearchField
          inputRef={searchRef}
          autoFocus={false}
          accessibilityLabel={gt`Filter logs`}
          clearAccessibilityLabel={gt`Clear log filter`}
          placeholder={gt`Filter pods, containers, lines`}
          value={search}
          onChangeText={setSearch}
        />
      </View>
      <View className="overflow-hidden rounded-2xl bg-grouped-card">
        <ListToggleRow
          label={gt`Hide empty containers`}
          value={hideEmpty}
          onValueChange={setHideEmpty}
        />
        <ListToggleRow
          label={gt`Auto-refresh`}
          description={gt`Every 5 seconds while open`}
          value={autoRefresh}
          onValueChange={setAutoRefresh}
        />
      </View>
      {view ? (
        <Text textRole="footnote" className="px-2 text-foreground-muted">
          {[
            gt`${plural({ count: view.podCount }, { one: part`${{ count: view.podCount }} pod`, other: part`${{ count: view.podCount }} pods` })}`,
            gt`${plural({ count: view.containerCount }, { one: part`${{ count: view.containerCount }} container`, other: part`${{ count: view.containerCount }} containers` })}`,
            view.errorCount > 0 ? gt`${{ count: view.errorCount }} with errors` : null,
            gt`fetched ${{ time: new Date(view.stack.fetchedAt).toLocaleTimeString() }}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      ) : null}
      {error !== null ? (
        <Notice tone="danger" icon="exclamationmark.triangle" message={error} />
      ) : null}
    </View>
  );

  return (
    <AppStackSheetFrame
      screenId="thread-app-stack-logs-native"
      title={gt`Pods and logs`}
      subtitle={stack ? displayStackName(stack) : null}
      actions={[
        {
          id: "copy",
          accessibilityLabel: gt`Copy all logs`,
          icon: "doc.on.doc",
          disabled: result === null,
          onPress: () => {
            if (result !== null) copyLogs(formatAllStackPodLogsForClipboard({ result }));
          },
        },
        {
          id: "refresh",
          accessibilityLabel: gt`Refresh logs`,
          icon: "arrow.clockwise",
          onPress: refresh,
        },
      ]}
    >
      <LegendList
        renderScrollComponent={NativeScrollView}
        data={items}
        keyExtractor={(item) => item.key}
        extraData={{ toggleService, podPreviews }}
        getItemType={(item) => item.kind}
        renderItem={({ item }) => {
          const url =
            item.kind === "entry" ? (podPreviews.get(item.entry.podName)?.url ?? null) : null;
          return (
            <LogListRow
              item={item}
              onToggleService={toggleService}
              onCopy={copyLogs}
              onOpenPreview={url === null ? null : () => void openUrl(url)}
            />
          );
        }}
        estimatedItemSize={160}
        recycleItems
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 16) + 16,
          paddingHorizontal: Platform.OS === "android" ? 8 : 16,
        }}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? (
            <View className="items-center py-10">
              <AppActivityIndicator />
            </View>
          ) : error === null ? (
            <Text className="pt-6 text-center text-sm text-foreground-muted">
              {searching ? gt`No logs match the filter.` : gt`No containers returned logs.`}
            </Text>
          ) : null
        }
      />
    </AppStackSheetFrame>
  );
}

function LogListRow(props: {
  readonly item: AppStackLogListItem;
  readonly onToggleService: (serviceKey: string) => void;
  readonly onCopy: (text: string) => void;
  readonly onOpenPreview: (() => void) | null;
}) {
  const gt = useGT();
  const { item } = props;
  if (item.kind === "entry") {
    return (
      <ContainerLogBlock
        entry={item.entry}
        onCopy={props.onCopy}
        onOpenPreview={props.onOpenPreview}
      />
    );
  }
  const { group } = item;
  const { serviceName, entryCount, errorCount } = group;
  const errors = gt`${plural({ count: errorCount }, { one: part`${{ count: errorCount }} error`, other: part`${{ count: errorCount }} errors` })}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: !item.collapsed }}
      accessibilityLabel={gt`${plural({ count: entryCount }, { one: part`${{ serviceName }}, ${{ count: entryCount }} container`, other: part`${{ serviceName }}, ${{ count: entryCount }} containers` })}`}
      onPress={() => props.onToggleService(group.serviceKey)}
      className="min-h-11 flex-row items-center gap-2 px-2 pt-4 pb-2 active:opacity-70"
    >
      <SymbolView
        name={item.collapsed ? "chevron.right" : "chevron.down"}
        size={12}
        tintColorClassName="accent-foreground-muted"
      />
      <Text textRole="footnote" className="flex-1 font-t3-medium text-foreground-muted">
        {serviceName}
      </Text>
      <Text textRole="footnote" className="tabular-nums text-foreground-muted">
        {errorCount > 0 ? `${errors} · ${entryCount}` : entryCount}
      </Text>
    </Pressable>
  );
}

function ContainerLogBlock(props: {
  readonly entry: AppStackPodLogEntry;
  readonly onCopy: (text: string) => void;
  readonly onOpenPreview: (() => void) | null;
}) {
  const gt = useGT();
  const { entry } = props;
  const { podName, containerName, restartCount } = entry;
  const logs = entry.logs.trimEnd();
  const meta = [
    entry.phase,
    entry.ready
      ? gt({ context: "state of a container" })`ready`
      : gt({ context: "state of a container" })`not ready`,
    gt`${plural({ count: restartCount }, { one: part`${{ count: restartCount }} restart`, other: part`${{ count: restartCount }} restarts` })}`,
    entry.state,
    stackPodLogOwnerLabel(entry),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <View className="mb-2 overflow-hidden rounded-2xl bg-grouped-card">
      <View className="flex-row items-center border-b border-border-subtle pl-3">
        <View className="min-w-0 flex-1 gap-0.5 py-2">
          <Text textRole="footnote" className="font-t3-medium text-foreground" numberOfLines={2}>
            {podName} / {containerName}
          </Text>
          <Text className="text-2xs text-foreground-muted" numberOfLines={2}>
            {meta}
          </Text>
          {entry.error ? (
            <Text className="text-2xs text-danger-foreground">{entry.error}</Text>
          ) : null}
        </View>
        {props.onOpenPreview ? (
          <IconButton
            icon="globe"
            accessibilityLabel={gt`Open the preview of ${{ podName }}`}
            onPress={props.onOpenPreview}
          />
        ) : null}
        <IconButton
          icon="doc.on.doc"
          accessibilityLabel={gt`Copy logs of ${{ podName }} / ${{ containerName }}`}
          disabled={logs.length === 0}
          onPress={() => props.onCopy(logs)}
        />
      </View>
      <Text selectable className="px-3 py-2 font-mono text-2xs leading-normal text-foreground">
        {logs.length > 0 ? logs : gt`No log lines returned.`}
      </Text>
    </View>
  );
}
