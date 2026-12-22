import { LegendList } from "@legendapp/list/react-native";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { displayStackName } from "@t3tools/client-runtime/app-stack-logs";
import {
  appStackStatusFilterLabel,
  appStackStatusLabel,
  appStackTone,
} from "@t3tools/client-runtime/app-stack-presentation";
import {
  APP_STACK_STATUS_FILTERS,
  appStackBundleApps,
  appStackMatchesStatusFilter,
  appStackPlatformMembers,
  appStackProtectionAction,
  appStackSelectionState,
  appStackStatusFilterCounts,
  type AppStackStatusFilter,
  isProtectedAppStack,
  primaryPreviewForStack,
  reconcileAppStackIds,
} from "@t3tools/client-runtime/app-stack-panel";
import { type AppStack, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Notice } from "../../components/ui/Notice";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { cn } from "../../lib/cn";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { AppStackNotices } from "./AppStackNotices";
import { AppStackSheetFrame } from "./AppStackSheetFrame";
import { AppStackVariantBadge } from "./AppStackVariantBadge";
import { APP_STACK_TONE_DOT_CLASS, appStackVariant } from "./appStackPresentation";
import { useAppStackActions } from "./useAppStackActions";
import { useAppStacks } from "./useAppStackQueries";

export function AppStackListSheet({
  route,
}: StaticScreenProps<{ readonly environmentId: string; readonly threadId: string }>) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const environmentId = EnvironmentId.make(route.params.environmentId);
  const threadRoute = {
    environmentId: route.params.environmentId,
    threadId: route.params.threadId,
  };
  const { backend, list, stacks, threadStacks, refresh } = useAppStacks(environmentId);
  const actions = useAppStackActions({
    environmentId,
    threadId: ThreadId.make(route.params.threadId),
    onChanged: refresh,
  });
  const [filter, setFilter] = useState<AppStackStatusFilter>("all");
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const counts = appStackStatusFilterCounts(stacks);
  const visibleStacks = stacks.filter((stack) => appStackMatchesStatusFilter(stack, filter));
  // A stack another client deleted, or one the filter hides, drops out of the selection.
  const selection = reconcileAppStackIds(selectedIds, visibleStacks);
  const selectedStacks = visibleStacks.filter((stack) => selection.has(stack.id));
  const allSelected = appStackSelectionState(selection, visibleStacks).checked;
  const deleting = selectedStacks.some((stack) => actions.pending.get(stack.id) === "delete");

  const toggleSelected = (stackId: string) => {
    const next = new Set(selection);
    if (next.has(stackId)) next.delete(stackId);
    else next.add(stackId);
    setSelectedIds(next);
  };
  const openStack = (stack: AppStack) =>
    navigation.dispatch(StackActions.push("ThreadAppStack", { ...threadRoute, stackId: stack.id }));
  const count = selectedStacks.length;

  const header = (
    <View className="gap-3 px-2 pb-3">
      <AppStackNotices actions={actions} />
      {list.error ? (
        <Notice tone="danger" icon="exclamationmark.triangle" message={list.error} />
      ) : null}
      {stacks.length > 0 ? (
        <SegmentedControl
          options={APP_STACK_STATUS_FILTERS.map((value) => ({
            value,
            label: `${appStackStatusFilterLabel(value, m)} ${counts[value]}`,
          }))}
          selected={filter}
          onSelect={(next) => {
            setFilter(next);
            setSelectedIds(
              reconcileAppStackIds(
                selection,
                stacks.filter((stack) => appStackMatchesStatusFilter(stack, next)),
              ),
            );
          }}
        />
      ) : null}
      {selecting ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Button
            tone="secondary"
            icon={allSelected ? "checkmark.circle.fill" : "circle"}
            label={
              allSelected
                ? gt`Deselect all`
                : gt({ context: "selects every listed App Stack" })`Select all`
            }
            disabled={visibleStacks.length === 0 || deleting}
            onPress={() =>
              setSelectedIds(
                allSelected ? new Set() : new Set(visibleStacks.map((stack) => stack.id)),
              )
            }
          />
          <Button
            tone="danger"
            icon="trash"
            label={
              count === 0
                ? gt({ context: "verb, deletes an App Stack" })`Delete`
                : gt({ context: "verb, deletes the selected App Stacks" })`Delete ${{ count }}`
            }
            accessibilityHint={count === 0 ? gt`Select stacks to delete` : undefined}
            loading={deleting}
            disabled={
              count === 0 ||
              !actions.canManage ||
              selectedStacks.some((stack) => actions.pending.has(stack.id))
            }
            onPress={() =>
              actions.confirmBulkDelete(selectedStacks, (failed) => {
                setSelectedIds(failed);
                if (failed.size === 0) setSelecting(false);
              })
            }
          />
        </View>
      ) : null}
    </View>
  );

  return (
    <AppStackSheetFrame
      screenId="thread-app-stacks-sheet-native"
      title={gt`App Stacks`}
      actions={
        selecting
          ? [
              {
                id: "done",
                accessibilityLabel: gt`Finish selecting`,
                icon: "checkmark",
                onPress: () => {
                  setSelecting(false);
                  setSelectedIds(new Set());
                },
              },
            ]
          : [
              {
                id: "new",
                accessibilityLabel: gt`New stack`,
                icon: "plus",
                disabled: !backend.enabled || !actions.canManage,
                onPress: () => navigation.navigate("ThreadAppStackNew", threadRoute),
              },
              {
                id: "select",
                accessibilityLabel: gt`Select stacks to delete`,
                icon: "checkmark.circle",
                disabled: stacks.length === 0 || !actions.canManage,
                onPress: () => setSelecting(true),
              },
            ]
      }
    >
      <LegendList
        renderScrollComponent={NativeScrollView}
        nestedScrollEnabled
        data={visibleStacks}
        keyExtractor={(stack) => stack.id}
        extraData={{ selecting, selection, pending: actions.pending, threadStacks }}
        renderItem={({ item }) => (
          <AppStackListRow
            stack={item}
            bundleApps={appStackBundleApps(item, stacks)}
            frontendUrls={frontendUrls(item, stacks)}
            onOpenUrl={(url) => void actions.openUrl(url)}
            current={threadStacks.some((stack) => stack.id === item.id)}
            selecting={selecting}
            selected={selection.has(item.id)}
            pending={actions.pending.has(item.id)}
            onPress={selecting ? () => toggleSelected(item.id) : () => openStack(item)}
          />
        )}
        estimatedItemSize={88}
        recycleItems
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        contentContainerStyle={{
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 16) + 16,
          paddingHorizontal: Platform.OS === "android" ? 8 : 16,
        }}
        ListHeaderComponent={header}
        ListEmptyComponent={
          (backend.isPending && backend.data === null) || (list.isPending && !list.data) ? (
            <View className="items-center py-10">
              <AppActivityIndicator />
            </View>
          ) : (
            <Text className="pt-6 text-center text-sm text-foreground-muted">
              {backend.data?.enabled === false
                ? gt`App Stacks are off in this environment.`
                : stacks.length > 0
                  ? gt`No stacks match this filter.`
                  : gt`No App Stacks.`}
            </Text>
          )
        }
      />
    </AppStackSheetFrame>
  );
}

interface FrontendUrl {
  readonly app: string | null;
  readonly url: string;
}

/** A platform record runs no pods; its member apps carry the URLs. */
function frontendUrls(stack: AppStack, stacks: ReadonlyArray<AppStack>): FrontendUrl[] {
  const platform = stack.platform === true;
  return (platform ? appStackPlatformMembers(stack, stacks) : [stack]).flatMap((target) => {
    const preview = primaryPreviewForStack(target);
    return preview ? [{ app: platform ? (target.app ?? target.id) : null, url: preview.url }] : [];
  });
}

function AppStackListRow(props: {
  readonly stack: AppStack;
  readonly bundleApps: ReadonlyArray<string> | null;
  readonly frontendUrls: ReadonlyArray<FrontendUrl>;
  readonly onOpenUrl: (url: string) => void;
  readonly current: boolean;
  readonly selecting: boolean;
  readonly selected: boolean;
  readonly pending: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { stack } = props;
  const name = displayStackName(stack);
  const variant = appStackVariant(stack);
  const status = appStackStatusLabel(stack.status, m);
  const detail = [
    status,
    props.current ? gt`This thread` : null,
    isProtectedAppStack(stack) ? appStackProtectionAction(stack, m).label : null,
    stack.branchName ?? null,
    props.bundleApps ? gt`Bundle ${{ apps: props.bundleApps.join(" + ") }}` : null,
    stack.platform === true
      ? gt({ context: "App Stack of a platform worktree" })`Platform`
      : (stack.namespace ?? null),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      accessibilityRole={props.selecting ? "checkbox" : "button"}
      accessibilityState={props.selecting ? { checked: props.selected } : { busy: props.pending }}
      accessibilityLabel={[name, variant, detail].join(", ")}
      disabled={props.selecting && props.pending}
      onPress={props.onPress}
      className="mb-2 flex-row items-center gap-3 rounded-2xl bg-grouped-card px-4 py-3 active:opacity-70"
    >
      {props.selecting ? (
        <SymbolView
          name={props.selected ? "checkmark.circle.fill" : "circle"}
          size={20}
          tintColorClassName={props.selected ? "accent-primary-text" : "accent-icon-subtle"}
        />
      ) : null}
      <View className="min-w-0 flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <Text textRole="body" className="shrink text-foreground" numberOfLines={1}>
            {name}
          </Text>
          <AppStackVariantBadge variant={variant} />
        </View>
        <View className="flex-row items-start gap-1.5">
          <View
            className={cn(
              "mt-1.5 size-1.5 rounded-full",
              APP_STACK_TONE_DOT_CLASS[appStackTone(stack.status)],
            )}
          />
          <Text textRole="footnote" className="shrink text-foreground-muted" numberOfLines={2}>
            {detail}
          </Text>
        </View>
        {props.frontendUrls.map((frontend) => (
          <Pressable
            key={frontend.url}
            accessibilityRole="link"
            accessibilityLabel={gt`Open ${{ url: frontend.url }}`}
            disabled={props.selecting}
            hitSlop={4}
            onPress={() => props.onOpenUrl(frontend.url)}
            className="active:opacity-60"
          >
            <Text textRole="footnote" className="text-primary-text" numberOfLines={2}>
              {frontend.app ? `${frontend.app}: ` : ""}
              {frontend.url.replace(/^https?:\/\//u, "")}
            </Text>
          </Pressable>
        ))}
      </View>
      {props.pending ? (
        <AppActivityIndicator size="small" />
      ) : props.selecting ? null : (
        <SymbolView name="chevron.right" size={12} tintColorClassName="accent-icon-subtle" />
      )}
    </Pressable>
  );
}
