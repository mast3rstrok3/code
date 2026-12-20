import { displayStackName } from "@t3tools/client-runtime/app-stack-logs";
import {
  appStackBundleApps,
  appStackPlatformMembers,
  isProtectedAppStack,
  isTransitioningAppStackStatus,
  previewUrlForService,
  primaryPreviewForStack,
} from "@t3tools/client-runtime/app-stack-panel";
import {
  appStackLifecycle,
  appStackStatusLabel,
} from "@t3tools/client-runtime/app-stack-presentation";
import { appStackStartDraft } from "@t3tools/client-runtime/app-stack-start";
import type { AppStack, ScopedThreadRef } from "@t3tools/contracts";
import { appStackVariantForComposePath } from "@t3tools/shared/appStack";
import { msg } from "gt-i18n";
import { type ReactNode, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { appStackEnvironment } from "../../state/appStacks.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { Button } from "../../ui/Button.tsx";
import { GroupedRow, GroupedSection } from "../../ui/Grouped.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { copyText } from "../../ui/uikit.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { TextBlock, ToggleRow } from "../settings/controls.tsx";
import {
  useAppStackBackend,
  useAppStackQuery,
  useAppStackRefresh,
  useAppStackStart,
  useThreadAppStackTarget,
} from "./appStackQueries.ts";
import {
  AppStackActionNotices,
  AppStackNotice,
  AppStackSpinner,
  AppStackStatusDot,
} from "./AppStackUI.tsx";
import {
  appStackCreateKey,
  type AppStackActions,
  type AppStackPendingAction,
  useAppStackActions,
} from "./useAppStackActions.ts";

/** The thread's App Stack, or the one opened from the list. */
export function AppStackScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const params = useRoute().params as DetailRoutes["ThreadAppStack"];
  const { environmentId } = params;
  const stackId = params.stackId ?? null;
  const [threadRef] = useState<ScopedThreadRef>(() => ({
    environmentId,
    threadId: params.threadId,
  }));
  const target = useThreadAppStackTarget(threadRef);
  const worktreePath = stackId === null ? target.path : null;
  const backend = useAppStackBackend(environmentId);
  const lookup = useAppStackQuery(
    backend.enabled && worktreePath !== null
      ? appStackEnvironment.byWorktree({ environmentId, input: { worktreePath } })
      : null,
  );
  const byId = useAppStackQuery(
    backend.enabled && stackId !== null
      ? appStackEnvironment.get({ environmentId, input: { stackId } })
      : null,
  );
  const stack = stackId === null ? (lookup.data?.stack ?? null) : byId.data;
  // The list carries the bundle siblings and a platform record's apps.
  const list = useAppStackQuery(
    backend.enabled && stack !== null && (stack.bundleId != null || stack.platform === true)
      ? appStackEnvironment.list({ environmentId, input: {} })
      : null,
  );
  const refresh = () => {
    backend.refresh();
    lookup.refresh();
    byId.refresh();
    list.refresh();
  };
  useAppStackRefresh(refresh, stack !== null && isTransitioningAppStackStatus(stack.status));
  const actions = useAppStackActions({ threadRef, branch: target.branch, onChanged: refresh });

  const query = stackId === null ? lookup : byId;
  const queryError = backend.error ?? query.error;
  const body = (() => {
    if (backend.data?.enabled === false) {
      return (
        <ListMessage
          key="off"
          icon="server.rack"
          title={m(msg("App Stacks are off"))}
          detail={m(msg("This environment has no App Stack controller configured."))}
        />
      );
    }
    if (stack !== null) {
      return (
        <StackDetail
          key="stack"
          threadRef={threadRef}
          stack={stack}
          listedStacks={list.data?.stacks ?? []}
          isCurrent={stackId === null}
          actions={actions}
          onDeleted={() => {
            if (stackId !== null) navigation.goBack();
          }}
        />
      );
    }
    if (backend.loading || query.loading) return <AppStackSpinner key="loading" />;
    if (queryError !== null) {
      return (
        <AppStackNotice
          key="error"
          tone="danger"
          message={queryError}
          action={<Button compact label={m(msg("Try again"))} onPress={refresh} />}
        />
      );
    }
    return (
      <NoStack
        key="none"
        threadRef={threadRef}
        worktreePath={worktreePath}
        branch={target.branch}
        actions={actions}
      />
    );
  })();

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{ text: stack === null ? m(msg("App Stack")) : displayStackName(stack) }}
      />
      <ScrollPage
        gap={20}
        paddingTop={12}
        paddingBottom={32}
        paddingHorizontal={16}
        refreshControl={{ refreshing: false, onRefresh: refresh }}
      >
        {actions.error === null && actions.notice === null ? null : (
          <AppStackActionNotices key="notices" actions={actions} />
        )}
        {body}
      </ScrollPage>
    </View>
  );
}

function AllStacksRow(props: { readonly threadRef: ScopedThreadRef }) {
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  return (
    <GroupedRow
      icon="server.rack"
      title={m(msg("All App Stacks"))}
      subtitle={m(msg("Every stack in this environment"))}
      chevron
      onPress={() => navigation.push("ThreadAppStacks", props.threadRef)}
    />
  );
}

/** Offers the plan's default shape in one tap, and the New Stack form for any other. */
function NoStack(props: {
  readonly threadRef: ScopedThreadRef;
  readonly worktreePath: string | null;
  readonly branch: string | null;
  readonly actions: AppStackActions;
}) {
  const { worktreePath, actions } = props;
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const { planLoading, start } = useAppStackStart({
    environmentId: props.threadRef.environmentId,
    draft: worktreePath === null ? null : appStackStartDraft(worktreePath),
    branch: props.branch,
    enabled: true,
  });
  const create = start?.create ?? null;
  const starting = worktreePath !== null && actions.pending.has(appStackCreateKey(worktreePath));
  return (
    <View layout={{ gap: 20 }}>
      <TextBlock
        title={m(msg("No App Stack"))}
        lines={[
          worktreePath === null
            ? m(msg("This thread has no worktree to deploy."))
            : m(msg`Nothing is deployed for ${{ path: worktreePath }}.`),
          actions.deniedReason,
        ]}
      />
      {worktreePath === null ? null : (
        <Button
          icon="play"
          tone="primary"
          fullWidth
          label={starting ? m(msg("Starting App Stack…")) : m(msg("Start App Stack"))}
          disabled={!actions.canManage || starting || planLoading || create === null}
          onPress={() => {
            if (create !== null) void actions.create(create);
          }}
        />
      )}
      <GroupedSection>
        <GroupedRow
          icon="slider.horizontal.3"
          title={m(msg("New Stack"))}
          subtitle={m(msg("Choose the worktree, variant and apps"))}
          chevron
          disabled={!actions.canManage}
          onPress={() => navigation.push("ThreadAppStackNew", props.threadRef)}
        />
        <AllStacksRow threadRef={props.threadRef} />
      </GroupedSection>
    </View>
  );
}

function StackDetail(props: {
  readonly threadRef: ScopedThreadRef;
  readonly stack: AppStack;
  readonly listedStacks: ReadonlyArray<AppStack>;
  readonly isCurrent: boolean;
  readonly actions: AppStackActions;
  readonly onDeleted: () => void;
}) {
  const { stack, actions } = props;
  const m = useMessages();
  const theme = useTheme();
  const isPlatform = stack.platform === true;
  const preview = primaryPreviewForStack(stack);
  const bundleApps = appStackBundleApps(stack, props.listedStacks);
  const variant = stack.variant ?? appStackVariantForComposePath(stack.composePath);
  const summary = [
    [stack.repoName, stack.branchName].filter(Boolean).join(" · "),
    isPlatform
      ? m(msg({ context: "App Stack that starts a platform's apps" })`Platform`)
      : (stack.namespace ?? m(msg("Namespace pending"))),
    bundleApps === null ? null : m(msg`Bundle: ${{ apps: bundleApps.join(" + ") }}`),
    variant === "prod" ? m(msg("Prod (production build)")) : m(msg("Dev (hot reload)")),
  ].filter(Boolean);

  return (
    <View layout={{ gap: 20 }}>
      <GroupedSection>
        <View
          layout={{
            gap: 6,
            paddingLeft: 16,
            paddingRight: 16,
            paddingTop: 14,
            paddingBottom: 14,
          }}
        >
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <AppStackStatusDot status={stack.status} />
            <Text fontSize={17} fontWeight="medium" color={theme.foreground}>
              {appStackStatusLabel(stack.status, m)}
            </Text>
          </View>
          <Text fontSize={14} color={theme.muted} numberOfLines={0} lineHeight={20}>
            {summary.join("\n")}
          </Text>
        </View>
      </GroupedSection>

      {stack.lastError ? <AppStackNotice tone="danger" message={stack.lastError} /> : null}

      {preview === null ? null : (
        <GroupedSection title={m(msg({ context: "App Stack section, its web preview" })`Preview`)}>
          <GroupedRow
            icon="globe"
            title={m(msg`Open ${{ app: preview.serviceName }}`)}
            subtitle={preview.url}
            chevron
            onPress={() => void actions.openUrl(preview.url)}
          />
          <GroupedRow
            icon="safari"
            title={m(msg("Open in system browser"))}
            onPress={() => void actions.openExternal(preview.url)}
          />
        </GroupedSection>
      )}

      {isPlatform ? (
        <PlatformApps
          members={appStackPlatformMembers(stack, props.listedStacks)}
          actions={actions}
        />
      ) : (
        <StackServices stack={stack} actions={actions} />
      )}

      <ManageSection {...props} />

      {stack.testPassword ? (
        <GroupedSection>
          <GroupedRow
            icon="key"
            title={m(msg("Copy test password"))}
            subtitle={m(msg("Password of this stack's seeded test users, unique to this stack"))}
            onPress={() => {
              if (stack.testPassword) copyText(stack.testPassword);
            }}
          />
        </GroupedSection>
      ) : null}

      {props.isCurrent ? (
        <GroupedSection>
          <AllStacksRow threadRef={props.threadRef} />
        </GroupedSection>
      ) : null}

      <GroupedSection title={m(msg("Worktree path"))}>
        <TextBlock lines={[stack.worktreePath]} />
        <GroupedRow
          icon="doc.on.doc"
          title={m(msg("Copy path"))}
          onPress={() => copyText(stack.worktreePath)}
        />
      </GroupedSection>
    </View>
  );
}

function ManageSection(props: {
  readonly threadRef: ScopedThreadRef;
  readonly stack: AppStack;
  readonly actions: AppStackActions;
  readonly onDeleted: () => void;
}) {
  const { stack, actions } = props;
  const m = useMessages();
  const theme = useTheme();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const pending = actions.pending.get(stack.id);
  const disabled = pending !== undefined || !actions.canManage;
  const lifecycle = appStackLifecycle(stack);
  const progress = (action: AppStackPendingAction): { readonly accessory?: ReactNode } =>
    pending === action ? { accessory: <ActivityIndicator /> } : {};
  return (
    <GroupedSection
      title={m(msg({ context: "App Stack section, its lifecycle actions" })`Manage`)}
      {...(actions.deniedReason === null ? {} : { footer: actions.deniedReason })}
    >
      {lifecycle.start === null ? (
        <GroupedRow
          icon="arrow.clockwise"
          title={m(msg({ context: "verb, restarts an App Stack" })`Restart`)}
          disabled={disabled}
          {...progress("restart")}
          onPress={() => void actions.restart(stack)}
        />
      ) : (
        <GroupedRow
          icon="play"
          title={m(msg({ context: "verb, starts an App Stack" })`Start`)}
          disabled={disabled}
          {...(lifecycle.start === "restart"
            ? { subtitle: m(msg("Starts the whole bundle again")) }
            : {})}
          {...progress("start")}
          onPress={() => void actions.start(stack)}
        />
      )}
      {lifecycle.canStop ? (
        <GroupedRow
          icon="stop.fill"
          title={m(msg({ context: "verb, stops an App Stack" })`Stop`)}
          disabled={disabled}
          {...progress("stop")}
          onPress={() => void actions.confirmStop(stack)}
        />
      ) : null}
      <ToggleRow
        title={m(msg({ context: "App Stack badge" })`Protected`)}
        description={m(msg("Shed last under memory pressure"))}
        value={isProtectedAppStack(stack)}
        disabled={disabled}
        onChange={() => void actions.toggleProtection(stack)}
      />
      {stack.platform === true ? null : (
        <GroupedRow
          icon="doc.text"
          title={m(msg({ context: "App Stack pod logs" })`Logs`)}
          subtitle={m(msg("Pod logs by service"))}
          chevron
          onPress={() =>
            navigation.push("ThreadAppStackLogs", { ...props.threadRef, stackId: stack.id })
          }
        />
      )}
      <GroupedRow
        icon="trash"
        title={m(msg("Delete"))}
        subtitle={m(msg("Removes the Kubernetes namespace"))}
        tint={theme.danger}
        disabled={disabled}
        {...progress("delete")}
        onPress={() => void actions.confirmDelete(stack, props.onDeleted)}
      />
    </GroupedSection>
  );
}

function StackServices(props: { readonly stack: AppStack; readonly actions: AppStackActions }) {
  const m = useMessages();
  const services = props.stack.services ?? [];
  return (
    <GroupedSection title={m(msg({ context: "App Stack section, its services" })`Services`)}>
      {services.length === 0 ? <TextBlock lines={[m(msg("No services reported."))]} /> : null}
      {services.map((service) => {
        const url = previewUrlForService(service, props.stack);
        const detail = [
          service.status,
          service.containerPort ? `:${service.containerPort}` : null,
          service.health,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <View key={service.name}>
            <GroupedRow
              title={service.name}
              subtitle={url === null ? detail : `${detail}\n${url.replace(/^https?:\/\//u, "")}`}
              {...(url === null
                ? {}
                : { chevron: true, onPress: () => void props.actions.openUrl(url) })}
            />
            {service.error ? <TextBlock tone="danger" lines={[service.error]} /> : null}
          </View>
        );
      })}
    </GroupedSection>
  );
}

function PlatformApps(props: {
  readonly members: ReadonlyArray<AppStack>;
  readonly actions: AppStackActions;
}) {
  const m = useMessages();
  return (
    <GroupedSection title={m(msg({ context: "App Stack section, the platform's apps" })`Apps`)}>
      {props.members.length === 0 ? <TextBlock lines={[m(msg("No apps reported."))]} /> : null}
      {props.members.map((member) => {
        const preview = primaryPreviewForStack(member);
        return (
          <GroupedRow
            key={member.id}
            title={member.app ?? member.id}
            subtitle={`${appStackStatusLabel(member.status, m)} · ${member.namespace ?? m(msg("Namespace pending"))}`}
            accessory={<AppStackStatusDot status={member.status} />}
            {...(preview === null
              ? {}
              : { chevron: true, onPress: () => void props.actions.openUrl(preview.url) })}
          />
        );
      })}
    </GroupedSection>
  );
}
