import { StackActions, useIsFocused, useNavigation } from "@react-navigation/native";
import type { StaticScreenProps } from "@react-navigation/native";
import { displayStackName } from "@t3tools/client-runtime/app-stack-logs";
import {
  appStackLifecycle,
  appStackStatusLabel,
  appStackTone,
} from "@t3tools/client-runtime/app-stack-presentation";
import {
  appStackBundleApps,
  appStackPlatformMembers,
  appStackProtectionAction,
  isProtectedAppStack,
  isTransitioningAppStackStatus,
  previewUrlForService,
  primaryPreviewForStack,
} from "@t3tools/client-runtime/app-stack-panel";
import { appStackStartDraft, resolveAppStackStart } from "@t3tools/client-runtime/app-stack-start";
import {
  type AppStack,
  type AppStackAutoCreateInput,
  EnvironmentId,
  ThreadId,
} from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import * as Dialog from "../../components/ui/Dialog";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListRow } from "../../components/ui/ListRow";
import { ListSection } from "../../components/ui/ListSection";
import { ListToggleRow } from "../../components/ui/ListToggleRow";
import { Notice } from "../../components/ui/Notice";
import { tryCopyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { cn } from "../../lib/cn";
import { appStackEnvironment } from "../../state/appStacks";
import { useEnvironmentQuery } from "../../state/query";
import { useThreadSelection } from "../../state/use-thread-selection";
import { AppStackNotices } from "./AppStackNotices";
import { AppStackSheetFrame } from "./AppStackSheetFrame";
import { AppStackVariantBadge } from "./AppStackVariantBadge";
import { APP_STACK_TONE_DOT_CLASS, appStackVariant } from "./appStackPresentation";
import { type AppStackActions, NEW_STACK_KEY, useAppStackActions } from "./useAppStackActions";
import { useAppStackBundlePlan, useAppStackRefresh, useAppStacks } from "./useAppStackQueries";

type AppStackSheetParams = {
  readonly environmentId: string;
  readonly threadId: string;
  /** Set when opened for one stack; otherwise the sheet shows the thread's stack. */
  readonly stackId?: string;
  /** What the start that opened this sheet answered. */
  readonly noticeMessage?: string;
  readonly noticeUrl?: string;
};

export function AppStackSheet(props: StaticScreenProps<AppStackSheetParams>) {
  // The New stack form returns here with the stack it started, so a new id starts afresh.
  return <AppStackSheetContent key={props.route.params.stackId ?? "thread"} {...props} />;
}

function AppStackSheetContent({ route }: StaticScreenProps<AppStackSheetParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { noticeMessage, noticeUrl } = route.params;
  const environmentId = EnvironmentId.make(route.params.environmentId);
  const threadId = ThreadId.make(route.params.threadId);
  const threadRoute = {
    environmentId: route.params.environmentId,
    threadId: route.params.threadId,
  };
  const stackId = route.params.stackId ?? null;
  const { selectedThread } = useThreadSelection();
  const { backend, lookup, list, stacks, threadPath, threadStack, threadStacks, ...queries } =
    useAppStacks(environmentId);
  const byId = useEnvironmentQuery(
    backend.enabled && stackId !== null
      ? appStackEnvironment.get({ environmentId, input: { stackId } })
      : null,
  );
  const stack = stackId === null ? threadStack : byId.data;
  const plan = useAppStackBundlePlan({
    environmentId,
    worktreePath: stackId === null && lookup.isSuccess && stack === null ? threadPath : null,
    branch: selectedThread?.branch ?? null,
    variant: "dev",
    enabled: backend.enabled,
  });
  const refreshById = byId.refresh;
  useAppStackRefresh(
    refreshById,
    focused && byId.data !== null && isTransitioningAppStackStatus(byId.data.status),
  );
  const refresh = () => {
    queries.refresh();
    refreshById();
  };
  const actions = useAppStackActions({
    environmentId,
    threadId,
    initialNotice:
      noticeMessage === undefined ? null : { message: noticeMessage, url: noticeUrl ?? null },
    onChanged: refresh,
  });
  const openStack = (target: AppStack) =>
    navigation.dispatch(
      StackActions.push("ThreadAppStack", { ...threadRoute, stackId: target.id }),
    );
  const openList = () => navigation.dispatch(StackActions.push("ThreadAppStacks", threadRoute));
  const openNew = () => navigation.navigate("ThreadAppStackNew", threadRoute);

  const queryError = backend.error ?? (stackId === null ? lookup.error : byId.error);
  const loading =
    stack === null &&
    ((backend.isPending && backend.data === null) ||
      (backend.enabled &&
        (stackId === null
          ? (lookup.isPending && lookup.data === null) || (list.isPending && list.data === null)
          : byId.isPending)));

  const body = (() => {
    if (loading) {
      return (
        <View className="items-center py-10">
          <AppActivityIndicator />
        </View>
      );
    }
    if (backend.data?.enabled === false) {
      return (
        <EmptyState
          variant="plain"
          title={gt`App Stacks are off`}
          detail={gt`This environment has no App Stack controller configured.`}
        />
      );
    }
    if (queryError !== null && stack === null) {
      return <Notice tone="danger" icon="exclamationmark.triangle" message={queryError} />;
    }
    if (stack === null) {
      return (
        <NoStackState
          worktreePath={threadPath}
          create={
            threadPath === null || plan.isLoading
              ? null
              : resolveAppStackStart(
                  appStackStartDraft(threadPath),
                  plan.data,
                  selectedThread?.branch ?? null,
                ).create
          }
          actions={actions}
          onCustomize={openNew}
          onOpenList={openList}
        />
      );
    }
    return (
      <StackDetail
        key={stack.id}
        stack={stack}
        listedStacks={stacks}
        isCurrent={stackId === null}
        // The worktree's other variant, such as its prod stack next to the dev one.
        otherStacks={
          stackId === null ? threadStacks.filter((candidate) => candidate.id !== stack.id) : []
        }
        actions={actions}
        onOpenStack={openStack}
        onOpenLogs={() =>
          navigation.navigate("ThreadAppStackLogs", { ...threadRoute, stackId: stack.id })
        }
        onOpenList={openList}
        onOpenNew={openNew}
        onDeleted={() => {
          if (stackId !== null) navigation.goBack();
        }}
      />
    );
  })();

  return (
    <AppStackSheetFrame
      screenId="thread-app-stack-sheet-native"
      // oxlint-disable-next-line t3code/no-untranslated-copy -- App Stack is a product name and stays English
      title={stack ? displayStackName(stack) : "App Stack"}
      actions={[
        {
          id: "refresh",
          accessibilityLabel: gt`Refresh App Stack`,
          icon: "arrow.clockwise",
          onPress: refresh,
        },
      ]}
    >
      <ScrollView
        nestedScrollEnabled
        className="flex-1"
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 16) + 16,
          paddingHorizontal: Platform.OS === "android" ? 8 : 20,
          paddingTop: 8,
          gap: Platform.OS === "android" ? 8 : 14,
        }}
      >
        <AppStackNotices actions={actions} />
        {body}
      </ScrollView>
    </AppStackSheetFrame>
  );
}

function NoStackState(props: {
  readonly worktreePath: string | null;
  /** Null until the worktree's bundle plan is known. */
  readonly create: AppStackAutoCreateInput | null;
  readonly actions: AppStackActions;
  readonly onCustomize: () => void;
  readonly onOpenList: () => void;
}) {
  const gt = useGT();
  const { worktreePath, create, actions } = props;
  return (
    <>
      <EmptyState
        variant="plain"
        title={gt`No App Stack`}
        detail={
          worktreePath === null
            ? gt`This thread has no worktree to deploy.`
            : gt`Nothing is deployed for ${{ worktreePath }}.`
        }
        action={
          worktreePath === null ? undefined : (
            <View className="items-center gap-2">
              <View>
                <Button
                  tone="primary"
                  icon="play"
                  label={gt`Start App Stack`}
                  loading={actions.pending.has(NEW_STACK_KEY)}
                  disabled={!actions.canManage || create === null}
                  accessibilityHint={actions.manageHint}
                  onPress={() => {
                    if (create !== null) void actions.startNew(create);
                  }}
                />
              </View>
              <View>
                <Button
                  tone="text"
                  icon="slider.horizontal.3"
                  label={gt`Customize…`}
                  disabled={!actions.canManage || actions.pending.has(NEW_STACK_KEY)}
                  accessibilityHint={
                    actions.manageHint ?? gt`Choose the variant, apps, services and namespace`
                  }
                  onPress={props.onCustomize}
                />
              </View>
            </View>
          )
        }
      />
      <ListSection footer={worktreePath === null ? undefined : actions.manageHint}>
        <AllStacksRow onPress={props.onOpenList} />
      </ListSection>
    </>
  );
}

function AllStacksRow(props: { readonly onPress: () => void }) {
  const gt = useGT();
  return (
    <ListRow
      icon="server.rack"
      label={gt`All App Stacks`}
      description={gt`Every stack in this environment`}
      onPress={props.onPress}
    />
  );
}

function StackDetail(props: {
  readonly stack: AppStack;
  readonly listedStacks: ReadonlyArray<AppStack>;
  readonly isCurrent: boolean;
  readonly otherStacks: ReadonlyArray<AppStack>;
  readonly actions: AppStackActions;
  readonly onOpenStack: (stack: AppStack) => void;
  readonly onOpenLogs: () => void;
  readonly onOpenList: () => void;
  readonly onOpenNew: () => void;
  readonly onDeleted: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { stack, actions } = props;
  const pending = actions.pending.get(stack.id);
  const busy = pending !== undefined || !actions.canManage;
  const lifecycle = appStackLifecycle(stack);
  const preview = primaryPreviewForStack(stack);
  const isPlatform = stack.platform === true;
  const bundleApps = appStackBundleApps(stack, props.listedStacks);
  const summary = [
    [stack.repoName, stack.branchName].filter(Boolean).join(" · ") || null,
    isPlatform
      ? gt({ context: "App Stack of a platform worktree" })`Platform`
      : (stack.namespace ?? gt`Namespace pending`),
    bundleApps ? gt`Bundle ${{ apps: bundleApps.join(" + ") }}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <>
      <ListSection>
        <View className="gap-1.5 px-4 py-3">
          <View className="flex-row flex-wrap items-center gap-2">
            <View
              className={cn(
                "size-2 rounded-full",
                APP_STACK_TONE_DOT_CLASS[appStackTone(stack.status)],
              )}
            />
            <Text textRole="body" className="font-t3-medium text-foreground">
              {appStackStatusLabel(stack.status, m)}
            </Text>
            <AppStackVariantBadge variant={appStackVariant(stack)} />
            {isProtectedAppStack(stack) ? (
              <Text textRole="footnote" className="text-foreground-muted">
                {appStackProtectionAction(stack, m).label}
              </Text>
            ) : null}
          </View>
          {summary ? (
            <Text selectable textRole="footnote" className="text-foreground-muted">
              {summary}
            </Text>
          ) : null}
        </View>
      </ListSection>

      {stack.lastError ? (
        <Notice tone="danger" icon="exclamationmark.triangle" message={stack.lastError} />
      ) : null}

      {preview || stack.testPassword ? (
        <ListSection title={gt({ context: "noun, a running app" })`Preview`}>
          {preview ? (
            <>
              <ListRow
                icon="globe"
                label={gt`Open ${{ serviceName: preview.serviceName }}`}
                description={preview.url}
                onPress={() => void actions.openUrl(preview.url)}
              />
              <ListRow
                icon="safari"
                label={gt`Open in system browser`}
                onPress={() => void actions.openExternal(preview.url)}
              />
            </>
          ) : null}
          {stack.testPassword ? <TestPasswordRow password={stack.testPassword} /> : null}
        </ListSection>
      ) : null}

      {isPlatform ? (
        <PlatformApps
          members={appStackPlatformMembers(stack, props.listedStacks)}
          onOpenUrl={(url) => void actions.openUrl(url)}
        />
      ) : (
        <StackServices stack={stack} onOpenUrl={(url) => void actions.openUrl(url)} />
      )}

      <ListSection title={gt`Manage`} footer={actions.manageHint}>
        {lifecycle.start !== null ? (
          <ListActionRow
            icon="play"
            label={gt({ context: "verb, starts an App Stack" })`Start`}
            description={
              lifecycle.start === "restart" ? gt`Starts the whole bundle again` : undefined
            }
            loading={pending === "start"}
            disabled={busy}
            onPress={() => void actions.start(stack)}
          />
        ) : (
          <ListActionRow
            icon="arrow.clockwise"
            label={gt({ context: "verb, restarts an App Stack" })`Restart`}
            loading={pending === "restart"}
            disabled={busy}
            onPress={() => actions.restart(stack)}
          />
        )}
        {lifecycle.canStop ? (
          <ListActionRow
            icon="stop.fill"
            label={gt({ context: "verb, stops an App Stack" })`Stop`}
            loading={pending === "stop"}
            disabled={busy}
            onPress={() => actions.confirmStop(stack)}
          />
        ) : null}
        <ListToggleRow
          icon="exclamationmark.shield"
          label={gt({ context: "App Stack setting" })`Protected`}
          description={gt`Shed last under memory pressure`}
          value={isProtectedAppStack(stack)}
          disabled={busy}
          onValueChange={(next) => {
            if (next === appStackProtectionAction(stack).nextProtected)
              actions.toggleProtection(stack);
          }}
        />
        {isPlatform ? null : (
          <ListRow
            icon="doc.text"
            label={gt`Pods and logs`}
            description={gt`Status, restarts and logs by service`}
            onPress={props.onOpenLogs}
          />
        )}
        <ListActionRow
          icon="trash"
          tone="danger"
          label={gt({ context: "verb, deletes an App Stack" })`Delete`}
          description={gt`Removes the Kubernetes namespace`}
          loading={pending === "delete"}
          disabled={busy}
          onPress={() => actions.confirmDelete(stack, props.onDeleted)}
        />
      </ListSection>

      {props.otherStacks.length > 0 ? (
        <ListSection title={gt`Also on this worktree`}>
          {props.otherStacks.map((other) => (
            <ListRow
              key={other.id}
              leading={
                <View
                  className={cn(
                    "size-2 rounded-full",
                    APP_STACK_TONE_DOT_CLASS[appStackTone(other.status)],
                  )}
                />
              }
              label={appStackVariant(other) === "prod" ? gt`Prod stack` : gt`Dev stack`}
              description={[appStackStatusLabel(other.status, m), other.namespace]
                .filter(Boolean)
                .join(" · ")}
              onPress={() => props.onOpenStack(other)}
            />
          ))}
        </ListSection>
      ) : null}

      {props.isCurrent ? (
        <ListSection>
          <AllStacksRow onPress={props.onOpenList} />
          <ListRow
            icon="plus"
            label={gt`New stack`}
            description={gt`Another worktree or variant`}
            disabled={!actions.canManage}
            onPress={props.onOpenNew}
          />
        </ListSection>
      ) : null}

      <ListSection title={gt`Worktree`}>
        <Text selectable textRole="footnote" className="p-4 text-foreground-muted">
          {stack.worktreePath}
        </Text>
      </ListSection>
    </>
  );
}

/** Copies the password of the stack's seeded test users without showing it. */
function TestPasswordRow(props: { readonly password: string }) {
  const gt = useGT();
  const [copied, setCopied] = useState(false);
  return (
    <ListActionRow
      icon={copied ? "checkmark" : "doc.on.doc"}
      label={copied ? gt`Test password copied` : gt`Copy test password`}
      description={gt`For this stack's seeded test users, unique to this stack`}
      onPress={() =>
        void tryCopyTextWithHaptic(props.password, { target: "test password" }).then((ok) => {
          setCopied(ok);
          if (!ok) Dialog.alert(gt`Could not copy`, gt`Try again.`);
        })
      }
    />
  );
}

function StackServices(props: {
  readonly stack: AppStack;
  readonly onOpenUrl: (url: string) => void;
}) {
  const gt = useGT();
  const services = props.stack.services ?? [];
  return (
    <ListSection title={gt`Services`}>
      {services.length === 0 ? (
        <Text textRole="footnote" className="p-4 text-foreground-muted">
          {gt`No services reported.`}
        </Text>
      ) : (
        services.map((service) => {
          const url = previewUrlForService(service, props.stack);
          const description = [
            service.status,
            service.containerPort ? `:${service.containerPort}` : null,
            service.health ?? null,
          ]
            .filter(Boolean)
            .join(" · ");
          return url === null ? (
            <View key={service.name} className="gap-1 px-4 py-3">
              <Text textRole="body" className="text-foreground">
                {service.name}
              </Text>
              <Text textRole="footnote" className="text-foreground-muted">
                {service.error ? `${description}\n${service.error}` : description}
              </Text>
            </View>
          ) : (
            <ListRow
              key={service.name}
              label={service.name}
              description={service.error ? `${description}\n${service.error}` : description}
              detail={url.replace(/^https?:\/\//u, "")}
              onPress={() => props.onOpenUrl(url)}
            />
          );
        })
      )}
    </ListSection>
  );
}

function PlatformApps(props: {
  readonly members: ReadonlyArray<AppStack>;
  readonly onOpenUrl: (url: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <ListSection title={gt`Apps`}>
      {props.members.length === 0 ? (
        <Text textRole="footnote" className="p-4 text-foreground-muted">
          {gt`No apps reported.`}
        </Text>
      ) : (
        props.members.map((member) => {
          const preview = primaryPreviewForStack(member);
          const label = member.app ?? member.id;
          const description = [
            appStackStatusLabel(member.status, m),
            member.namespace ?? gt`Namespace pending`,
          ].join(" · ");
          return preview === null ? (
            <View key={member.id} className="gap-1 px-4 py-3">
              <Text textRole="body" className="text-foreground">
                {label}
              </Text>
              <Text textRole="footnote" className="text-foreground-muted">
                {description}
              </Text>
            </View>
          ) : (
            <ListRow
              key={member.id}
              label={label}
              description={description}
              onPress={() => props.onOpenUrl(preview.url)}
            />
          );
        })
      )}
    </ListSection>
  );
}
