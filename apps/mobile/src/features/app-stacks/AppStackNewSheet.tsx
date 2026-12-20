import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { normalizeStackWorktreePath } from "@t3tools/client-runtime/app-stack-logs";
import { appStackBundleMemberDescription } from "@t3tools/client-runtime/app-stack-panel";
import {
  type AppStackStartDraft,
  type AppStackStartMember,
  appStackStartDraft,
  resolveAppStackStart,
  retargetAppStackStart,
  toggleAppStackStartApp,
  toggleAppStackStartService,
} from "@t3tools/client-runtime/app-stack-start";
import { type AppStackBundlePlan, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Keyboard, Platform, Pressable, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { ListSection } from "../../components/ui/ListSection";
import { ListToggleRow } from "../../components/ui/ListToggleRow";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useDebouncedValue } from "../../state/queries";
import { useThreadSelection } from "../../state/use-thread-selection";
import { AppStackNotices } from "./AppStackNotices";
import { AppStackSheetFrame } from "./AppStackSheetFrame";
import { CREATE_WORKTREES_KEY, NEW_STACK_KEY, useAppStackActions } from "./useAppStackActions";
import { useAppStackBundlePlan, useAppStacks } from "./useAppStackQueries";

const PLAN_DEBOUNCE_MS = 300;

export function AppStackNewSheet({
  route,
}: StaticScreenProps<{ readonly environmentId: string; readonly threadId: string }>) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { environmentId: routeEnvironmentId, threadId: routeThreadId } = route.params;
  const environmentId = EnvironmentId.make(routeEnvironmentId);
  const { selectedThread, selectedThreadProject } = useThreadSelection();
  const branch = selectedThread?.branch ?? null;
  const { backend, threadPath, refresh } = useAppStacks(environmentId);
  const actions = useAppStackActions({
    environmentId,
    threadId: ThreadId.make(routeThreadId),
    onChanged: refresh,
  });

  const [edited, setDraft] = useState<AppStackStartDraft | null>(null);
  const draft = edited ?? appStackStartDraft(threadPath ?? "");
  const typedPath = draft.worktreePath.trim();
  const planPath = useDebouncedValue(typedPath, PLAN_DEBOUNCE_MS);
  const plan = useAppStackBundlePlan({
    environmentId,
    worktreePath: planPath === "" ? null : normalizeStackWorktreePath(planPath),
    branch,
    variant: draft.variant,
    enabled: backend.enabled,
  });
  const planLoading = typedPath !== "" && (planPath !== typedPath || plan.isLoading);
  const currentPlan = planPath === typedPath ? plan.data : null;
  const start = resolveAppStackStart(draft, currentPlan, branch);
  const { create, createWorktrees } = start;

  const starting = actions.pending.has(NEW_STACK_KEY);
  const creatingWorktrees = actions.pending.has(CREATE_WORKTREES_KEY);
  const busy = starting || creatingWorktrees;

  const submit = async () => {
    if (create === null || planLoading || busy) return;
    Keyboard.dismiss();
    const started = await actions.startNew(create);
    // A reserved branch has no stack to show, so its notice and link stay on the form.
    if (started === null || started.stack === null || !navigation.isFocused()) return;
    const params = {
      environmentId: routeEnvironmentId,
      threadId: routeThreadId,
      stackId: started.stack.id,
      noticeMessage: started.notice?.message,
      noticeUrl: started.notice?.url ?? undefined,
    };
    const state = navigation.getState();
    navigation.dispatch(
      state?.routes[state.index - 1]?.name === "ThreadAppStack"
        ? StackActions.popTo("ThreadAppStack", params)
        : StackActions.replace("ThreadAppStack", params),
    );
  };

  const pathChoices = [
    { label: gt`Thread worktree`, path: selectedThread?.worktreePath },
    { label: gt`Workspace root`, path: selectedThreadProject?.workspaceRoot },
  ].flatMap(({ label, path }, index, all) => {
    const normalized = normalizeStackWorktreePath(path ?? "");
    const repeated = all
      .slice(0, index)
      .some((choice) => normalizeStackWorktreePath(choice.path ?? "") === normalized);
    return normalized === "" || repeated ? [] : [{ label, path: normalized }];
  });

  const status =
    actions.manageHint ??
    (typedPath === ""
      ? gt`Enter a worktree path.`
      : planLoading
        ? gt`Looking up the apps of this worktree…`
        : create === null
          ? gt`Check at least one app.`
          : start.namespacePlaceholder === null
            ? gt`Each app gets its own namespace.`
            : null);

  if (backend.data?.enabled === false) {
    return (
      <AppStackSheetFrame screenId="thread-app-stack-new-native" title={gt`New stack`}>
        <EmptyState
          variant="plain"
          title={gt`App Stacks are off`}
          detail={gt`This environment has no App Stack controller configured.`}
        />
      </AppStackSheetFrame>
    );
  }

  return (
    <AppStackSheetFrame screenId="thread-app-stack-new-native" title={gt`New stack`}>
      {/* iOS insets the scroll view for the keyboard itself. */}
      <KeyboardAvoidingView
        automaticOffset
        behavior="padding"
        enabled={Platform.OS === "android"}
        className="flex-1"
      >
        <NativeScrollView
          nestedScrollEnabled
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
          contentContainerStyle={{
            paddingTop: 8,
            paddingBottom: 24,
            paddingHorizontal: Platform.OS === "android" ? 8 : 20,
            gap: Platform.OS === "android" ? 12 : 18,
          }}
        >
          <ListSection title={gt`Worktree`}>
            {pathChoices.map((choice) => (
              <ListChoiceRow
                key={choice.path}
                label={choice.label}
                description={choice.path}
                selected={normalizeStackWorktreePath(typedPath) === choice.path}
                disabled={busy}
                onPress={() =>
                  setDraft(retargetAppStackStart(draft, { worktreePath: choice.path }))
                }
              />
            ))}
            <View className="px-3 py-3">
              <TextInput
                // Wraps, so a long path stays readable; return closes the keyboard.
                multiline
                submitBehavior="blurAndSubmit"
                returnKeyType="done"
                accessibilityLabel={gt`Worktree path`}
                placeholder={threadPath ?? gt`Worktree path`}
                value={draft.worktreePath}
                onChangeText={(text) =>
                  setDraft(
                    retargetAppStackStart(draft, { worktreePath: text.replace(/[\r\n]+/gu, "") }),
                  )
                }
                editable={!busy}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
              />
            </View>
          </ListSection>

          <ListSection title={gt({ context: "dev or prod App Stack" })`Variant`}>
            <ListChoiceRow
              label={gt`Dev (hot reload)`}
              description={gt`Dev servers with hot reload over the mounted worktree.`}
              selected={draft.variant === "dev"}
              disabled={busy}
              onPress={() => setDraft(retargetAppStackStart(draft, { variant: "dev" }))}
            />
            <ListChoiceRow
              label={gt`Prod (production build)`}
              description={gt`Builds the production image from this worktree and runs it without source mounts. Nothing starts it for you; rebuild after every change.`}
              selected={draft.variant === "prod"}
              disabled={busy}
              onPress={() => setDraft(retargetAppStackStart(draft, { variant: "prod" }))}
            />
          </ListSection>

          {planLoading ? (
            <View className="items-center py-4">
              <AppActivityIndicator />
            </View>
          ) : null}
          {currentPlan === null ? null : (
            <BundleApps
              plan={currentPlan}
              members={start.members}
              disabled={busy}
              onToggleApp={(app, included) =>
                setDraft(toggleAppStackStartApp(draft, currentPlan, app, included))
              }
              onToggleService={(app, service, included) =>
                setDraft(toggleAppStackStartService(draft, app, service, included))
              }
            />
          )}
          {createWorktrees === null ? null : (
            <ListSection footer={gt`Start creates the missing worktrees first.`}>
              <ListActionRow
                icon="folder.badge.plus"
                label={gt`Create worktrees only`}
                loading={creatingWorktrees}
                disabled={busy || !actions.canManage}
                onPress={() => {
                  Keyboard.dismiss();
                  void actions.createWorktrees(createWorktrees).then(plan.refresh);
                }}
              />
            </ListSection>
          )}

          {start.namespacePlaceholder === null ? null : (
            <ListSection title={gt`Kubernetes namespace`}>
              <View className="px-3 py-3">
                <TextInput
                  accessibilityLabel={gt`Kubernetes namespace`}
                  placeholder={start.namespacePlaceholder}
                  value={draft.namespace}
                  onChangeText={(namespace) => setDraft({ ...draft, namespace })}
                  editable={!busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  returnKeyType="done"
                />
              </View>
            </ListSection>
          )}
        </NativeScrollView>

        <View
          className="gap-2 border-t border-border-subtle bg-sheet px-4 pt-3"
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
        >
          <AppStackNotices actions={actions} />
          {status === null ? null : (
            <Text textRole="footnote" className="text-center text-foreground-muted">
              {status}
            </Text>
          )}
          <Button
            tone="primary"
            icon="play"
            fullWidth
            label={gt({ context: "verb, starts an App Stack" })`Start`}
            loading={starting}
            disabled={
              create === null ||
              planLoading ||
              creatingWorktrees ||
              !actions.canManage ||
              !backend.enabled
            }
            accessibilityHint={status ?? undefined}
            onPress={() => void submit()}
          />
        </View>
      </KeyboardAvoidingView>
    </AppStackSheetFrame>
  );
}

function BundleApps(props: {
  readonly plan: AppStackBundlePlan;
  readonly members: ReadonlyArray<AppStackStartMember>;
  readonly disabled: boolean;
  readonly onToggleApp: (app: string, included: boolean) => void;
  readonly onToggleService: (app: string, service: string, included: boolean) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { branch } = props.plan;
  // Collapsed, because a platform bundle lists dozens of services.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleExpanded = (app: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(app)) next.delete(app);
      else next.add(app);
      return next;
    });
  return (
    <ListSection
      title={gt`Apps on ${{ branch }}`}
      footer={gt`Checked apps run from their worktrees on this branch and reach each other. Unchecked apps stay on their standing dev copies. Unchecked services do not start.`}
    >
      {props.members.map(({ member, own, selected, services }) => {
        const { app } = member;
        const open = expanded.has(app);
        const count = services.filter((service) => service.included).length;
        return (
          <View key={app} className="border-b border-border-subtle">
            <ListToggleRow
              label={app}
              description={appStackBundleMemberDescription(member, { own, selected, branch }, m)}
              value={selected}
              disabled={own || props.disabled}
              onValueChange={(included) => props.onToggleApp(app, included)}
            />
            {selected && services.length > 0 ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  accessibilityLabel={gt`Services of ${{ app }}, ${{ count }} of ${{ total: services.length }} start`}
                  onPress={() => toggleExpanded(app)}
                  className="min-h-12 flex-row items-center gap-2 px-4 active:opacity-70"
                >
                  <SymbolView
                    name={open ? "chevron.down" : "chevron.right"}
                    size={12}
                    tintColorClassName="accent-foreground-muted"
                  />
                  <Text textRole="footnote" className="text-foreground-muted">
                    {gt`Services: ${{ count }} of ${{ total: services.length }}`}
                  </Text>
                </Pressable>
                {open
                  ? services.map((service) => {
                      const disabled = service.locked || props.disabled;
                      return (
                        <Pressable
                          key={service.name}
                          accessibilityRole="checkbox"
                          accessibilityLabel={service.name}
                          accessibilityHint={
                            service.locked ? gt`An app needs at least one service` : undefined
                          }
                          accessibilityState={{ checked: service.included, disabled }}
                          disabled={disabled}
                          onPress={() =>
                            props.onToggleService(app, service.name, !service.included)
                          }
                          className="min-h-12 flex-row items-center gap-3 py-2 pl-9 pr-4 active:opacity-70"
                        >
                          <SymbolView
                            name={service.included ? "checkmark.circle.fill" : "circle"}
                            size={20}
                            tintColorClassName={
                              disabled || !service.included
                                ? "accent-icon-subtle"
                                : "accent-primary-text"
                            }
                          />
                          <Text textRole="body" className="min-w-0 flex-1 text-foreground">
                            {service.name}
                          </Text>
                        </Pressable>
                      );
                    })
                  : null}
              </>
            ) : null}
          </View>
        );
      })}
    </ListSection>
  );
}
