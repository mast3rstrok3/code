import {
  displayStackName,
  normalizeStackWorktreePath,
} from "@t3tools/client-runtime/app-stack-logs";
import {
  APP_STACK_STATUS_FILTERS,
  appStackMatchesStatusFilter,
  appStackSelectionState,
  appStackStatusFilterCounts,
  type AppStackStatusFilter,
  isProtectedAppStack,
  orderAppStacksForPanel,
  shouldPollAppStacks,
} from "@t3tools/client-runtime/app-stack-panel";
import {
  appStackStatusFilterLabel,
  appStackStatusLabel,
} from "@t3tools/client-runtime/app-stack-presentation";
import type { AppStack, ScopedThreadRef } from "@t3tools/contracts";
import { msg, part, plural } from "gt-i18n";
import { useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { appStackEnvironment } from "../../state/appStacks.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { FilterChips, ListMessage } from "../forge/ForgeUI.tsx";
import {
  useAppStackBackend,
  useAppStackQuery,
  useAppStackRefresh,
  useThreadAppStackTarget,
} from "./appStackQueries.ts";
import {
  AppStackActionNotices,
  AppStackNotice,
  AppStackSpinner,
  AppStackStatusDot,
} from "./AppStackUI.tsx";
import { useAppStackActions } from "./useAppStackActions.ts";

/** Every App Stack of the environment, the thread's first, with a bulk delete. */
export function AppStackListScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const params = useRoute().params as DetailRoutes["ThreadAppStacks"];
  const { environmentId } = params;
  const [threadRef] = useState<ScopedThreadRef>(() => ({
    environmentId,
    threadId: params.threadId,
  }));
  const target = useThreadAppStackTarget(threadRef);
  const backend = useAppStackBackend(environmentId);
  const list = useAppStackQuery(
    backend.enabled ? appStackEnvironment.list({ environmentId, input: {} }) : null,
  );
  const stacks = orderAppStacksForPanel({
    currentStack: null,
    listedStacks: list.data?.stacks ?? [],
    currentWorktreePath: target.path ?? "",
  });
  const refresh = () => {
    backend.refresh();
    list.refresh();
  };
  useAppStackRefresh(refresh, shouldPollAppStacks(null, stacks));
  const actions = useAppStackActions({ threadRef, branch: target.branch, onChanged: refresh });

  const [filter, setFilter] = useState<AppStackStatusFilter>("all");
  // Null outside selection mode. Only visible stacks count, so nothing hidden is ever deleted.
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const counts = appStackStatusFilterCounts(stacks);
  const visible = stacks.filter((stack) => appStackMatchesStatusFilter(stack, filter));
  const selected = visible.filter((stack) => selection?.has(stack.id) === true);
  const deleting = [...actions.pending.values()].includes("delete");
  const loading = (backend.loading || list.loading) && stacks.length === 0;
  const error = backend.error ?? list.error;

  const toggle = (stackId: string) =>
    setSelection((current) => {
      const next = new Set(current);
      if (!next.delete(stackId)) next.add(stackId);
      return next;
    });

  const empty = (() => {
    if (backend.data?.enabled === false) {
      return (
        <ListMessage
          key="empty"
          icon="server.rack"
          title={m(msg("App Stacks are off"))}
          detail={m(msg("This environment has no App Stack controller configured."))}
        />
      );
    }
    if (loading) return <AppStackSpinner key="empty" />;
    if (visible.length > 0 || (error !== null && stacks.length === 0)) return null;
    return stacks.length === 0 ? (
      <ListMessage key="empty" icon="server.rack" title={m(msg("No App Stacks"))} />
    ) : (
      <ListMessage
        key="empty"
        icon="server.rack"
        title={m(msg("No stacks with this status"))}
        detail={m(msg("Pick another filter to see the rest."))}
      />
    );
  })();

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{ text: m(msg("App Stacks")) }}
        actions={{
          items:
            selection !== null
              ? [{ id: "done", title: m(msg("Done")), systemImage: "checkmark" }]
              : [
                  ...(actions.canManage && stacks.length > 0
                    ? [
                        {
                          id: "select",
                          title: m(msg("Select stacks to delete")),
                          systemImage: "checkmark.circle",
                        },
                      ]
                    : []),
                  ...(actions.canManage && backend.enabled
                    ? [{ id: "new", title: m(msg("New Stack")), systemImage: "plus" }]
                    : []),
                ],
          onSelect: (id) => {
            if (id === "new") navigation.push("ThreadAppStackNew", threadRef);
            else setSelection(id === "select" ? new Set() : null);
          },
        }}
      />
      <ScrollPage
        lazy
        gap={10}
        paddingTop={12}
        paddingBottom={32}
        paddingHorizontal={16}
        refreshControl={{ refreshing: false, onRefresh: refresh }}
      >
        {actions.error === null && actions.notice === null ? null : (
          <AppStackActionNotices key="notices" actions={actions} />
        )}
        {error === null ? null : <AppStackNotice key="error" tone="danger" message={error} />}
        {actions.deniedReason === null || !backend.enabled ? null : (
          <AppStackNotice key="denied" message={actions.deniedReason} />
        )}
        {stacks.length === 0 ? null : (
          <FilterChips
            key="filters"
            options={APP_STACK_STATUS_FILTERS.map((value) => ({
              value,
              label: `${appStackStatusFilterLabel(value, m)} · ${counts[value]}`,
            }))}
            selected={filter}
            onSelect={setFilter}
          />
        )}
        {selection === null || visible.length === 0 ? null : (
          <SelectionBar
            key="selection"
            count={selected.length}
            allSelected={appStackSelectionState(selection, visible).checked}
            deleting={deleting}
            onSelectAll={(all) =>
              setSelection(new Set(all ? visible.map((stack) => stack.id) : []))
            }
            onDelete={() =>
              void actions.confirmBulkDelete(selected, (failed) =>
                setSelection(failed.size === 0 ? null : failed),
              )
            }
          />
        )}
        {visible.map((stack) => (
          <StackRow
            key={stack.id}
            stack={stack}
            current={normalizeStackWorktreePath(stack.worktreePath) === target.path}
            selected={selection === null ? null : selection.has(stack.id)}
            pending={actions.pending.has(stack.id)}
            onPress={() => {
              if (selection !== null) toggle(stack.id);
              else navigation.push("ThreadAppStack", { ...threadRef, stackId: stack.id });
            }}
          />
        ))}
        {empty}
      </ScrollPage>
    </View>
  );
}

function SelectionBar(props: {
  readonly count: number;
  readonly allSelected: boolean;
  readonly deleting: boolean;
  readonly onSelectAll: (all: boolean) => void;
  readonly onDelete: () => void;
}) {
  const m = useMessages();
  const { count } = props;
  return (
    <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <Button
        compact
        label={props.allSelected ? m(msg("Deselect all")) : m(msg("Select all"))}
        disabled={props.deleting}
        onPress={() => props.onSelectAll(!props.allSelected)}
      />
      <Button
        compact
        tone="danger"
        icon="trash"
        label={
          props.deleting
            ? m(msg("Deleting…"))
            : m(
                msg`${plural({ count }, { one: part`Delete ${{ count }} stack`, other: part`Delete ${{ count }} stacks` })}`,
              )
        }
        disabled={props.deleting || count === 0}
        onPress={props.onDelete}
      />
    </View>
  );
}

function StackRow(props: {
  readonly stack: AppStack;
  readonly current: boolean;
  /** Null outside selection mode. */
  readonly selected: boolean | null;
  readonly pending: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const { stack, selected } = props;
  const detail = [
    appStackStatusLabel(stack.status, m),
    props.current ? m(msg("This thread")) : null,
    stack.branchName,
    stack.platform === true
      ? m(msg({ context: "App Stack that starts a platform's apps" })`Platform`)
      : stack.namespace,
    isProtectedAppStack(stack) ? m(msg({ context: "App Stack badge" })`Protected`) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      onPress={props.onPress}
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 64,
        paddingLeft: 16,
        paddingRight: 16,
        paddingTop: 12,
        paddingBottom: 12,
      }}
      style={{ background: theme.groupedCard, cornerRadius: 20 }}
    >
      {selected === null ? (
        <AppStackStatusDot status={stack.status} />
      ) : (
        <Icon
          name={selected ? "checkmark.circle.fill" : "circle"}
          size={22}
          color={selected ? theme.primaryText : theme.tertiary}
        />
      )}
      <View layout={{ flex: 1, gap: 3 }}>
        <Text fontSize={17} color={theme.foreground} numberOfLines={1}>
          {displayStackName(stack)}
        </Text>
        <Text fontSize={14} color={theme.muted} numberOfLines={2}>
          {detail}
        </Text>
      </View>
      {props.pending ? (
        <ActivityIndicator />
      ) : selected === null ? (
        <Icon name="chevron.right" size={16} color={theme.chevron} />
      ) : null}
    </Pressable>
  );
}
