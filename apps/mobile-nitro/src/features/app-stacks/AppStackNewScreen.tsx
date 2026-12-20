import { normalizeStackWorktreePath } from "@t3tools/client-runtime/app-stack-logs";
import {
  appStackBundleMemberDescription,
  autoCreateNotice,
} from "@t3tools/client-runtime/app-stack-panel";
import {
  type AppStackStartDraft,
  appStackStartDraft,
  type AppStackStartMember,
  retargetAppStackStart,
  toggleAppStackStartApp,
  toggleAppStackStartService,
} from "@t3tools/client-runtime/app-stack-start";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { APP_STACK_VARIANTS } from "@t3tools/shared/appStack";
import { msg } from "gt-i18n";
import { useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { View } from "nitro-ui-renderer";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { Button } from "../../ui/Button.tsx";
import { GroupedSection } from "../../ui/Grouped.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { dismissKeyboard, showAlert } from "../../ui/uikit.ts";
import { ChoiceRow, FieldRow, Note, ToggleRow } from "../settings/controls.tsx";
import {
  useAppStackBackend,
  useAppStackRefresh,
  useAppStackStart,
  useThreadAppStackTarget,
} from "./appStackQueries.ts";
import { AppStackActionNotices, AppStackSpinner } from "./AppStackUI.tsx";
import { appStackCreateKey, useAppStackActions } from "./useAppStackActions.ts";

/** Web's New Stack form: a worktree, its variant, the bundle's apps and services, a namespace. */
export function AppStackNewScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const params = useRoute().params as DetailRoutes["ThreadAppStackNew"];
  const { environmentId } = params;
  const [threadRef] = useState<ScopedThreadRef>(() => ({
    environmentId,
    threadId: params.threadId,
  }));
  const target = useThreadAppStackTarget(threadRef);
  const [draft, setDraft] = useState(() => appStackStartDraft(target.path ?? ""));
  // The field keeps its own text, so a quick choice replaces it with a new field.
  const [pathField, setPathField] = useState({ revision: 0, text: draft.worktreePath });
  const backend = useAppStackBackend(environmentId);
  const { plan, planLoading, refreshPlan, start } = useAppStackStart({
    environmentId,
    draft,
    branch: target.branch,
    enabled: backend.enabled,
  });
  const refresh = () => {
    backend.refresh();
    refreshPlan();
  };
  useAppStackRefresh(refresh, false);
  const actions = useAppStackActions({ threadRef, branch: target.branch, onChanged: refresh });

  const choosePath = (worktreePath: string) => {
    setDraft((current) => retargetAppStackStart(current, { worktreePath }));
    setPathField((current) => ({ revision: current.revision + 1, text: worktreePath }));
  };
  const choices = [
    { title: m(msg("Active worktree")), path: target.worktreePath },
    { title: m(msg("Workspace root")), path: target.workspaceRoot },
  ].filter((choice): choice is { title: string; path: string } => choice.path !== null);
  const typedPath = normalizeStackWorktreePath(draft.worktreePath);

  const create = start?.create ?? null;
  const worktrees = start?.createWorktrees ?? null;
  const pending =
    create === null ? undefined : actions.pending.get(appStackCreateKey(create.worktreePath));

  const submit = async () => {
    if (create === null) return;
    dismissKeyboard();
    const result = await actions.create(create);
    const stack = result?.stack ?? null;
    if (result === null || stack === null) return;
    const notice = autoCreateNotice(result, mNow);
    if (notice !== null) {
      actions.dismissNotice();
      await showAlert(mNow(msg("App Stack")), notice.message);
    }
    if (!navigation.isFocused()) return;
    const below = navigation.getState().routes.at(-2);
    const belowParams = below?.params as Partial<DetailRoutes["ThreadAppStack"]> | undefined;
    if (
      below?.name === "ThreadAppStack" &&
      belowParams?.stackId === undefined &&
      create.worktreePath === target.path
    ) {
      navigation.goBack();
    } else {
      navigation.replace("ThreadAppStack", { ...threadRef, stackId: stack.id });
    }
  };

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar title={{ text: m(msg("New Stack")) }} />
      <ScrollPage lazy gap={20} paddingTop={12} paddingBottom={32} paddingHorizontal={16}>
        {actions.error === null && actions.notice === null ? null : (
          <AppStackActionNotices key="notices" actions={actions} />
        )}
        <GroupedSection key="path" title={m(msg("Worktree path"))}>
          <FieldRow
            key={pathField.revision}
            placeholder={target.path ?? "/path/to/worktree"}
            defaultValue={pathField.text}
            onChange={(worktreePath) =>
              setDraft((current) => retargetAppStackStart(current, { worktreePath }))
            }
          />
          {choices.map((choice) => (
            <ChoiceRow
              key={choice.title}
              title={choice.title}
              description={choice.path}
              selected={normalizeStackWorktreePath(choice.path) === typedPath}
              onPress={() => choosePath(choice.path)}
            />
          ))}
        </GroupedSection>
        <GroupedSection key="variant" title={m(msg("Stack variant"))}>
          {APP_STACK_VARIANTS.map((variant) => (
            <ChoiceRow
              key={variant}
              title={
                variant === "dev" ? m(msg("Dev (hot reload)")) : m(msg("Prod (production build)"))
              }
              description={
                variant === "dev"
                  ? m(msg("Dev servers with hot reload over the mounted worktree."))
                  : m(
                      msg(
                        "Builds the production image from this worktree and runs it without source mounts. Nothing starts it for you; rebuild after every change.",
                      ),
                    )
              }
              selected={draft.variant === variant}
              onPress={() => setDraft((current) => retargetAppStackStart(current, { variant }))}
            />
          ))}
        </GroupedSection>
        {planLoading ? <AppStackSpinner key="plan" /> : null}
        {plan === null || start === null ? null : (
          <GroupedSection
            key="apps"
            title={m(msg`Apps on ${{ branch: plan.branch }}`)}
            footer={m(
              msg(
                "Checked apps run from their worktrees on this branch and reach each other. Unchecked apps stay on their standing dev copies. Unchecked services do not start.",
              ),
            )}
          >
            {start.members.map((entry) => (
              <BundleMember
                key={entry.member.app}
                entry={entry}
                branch={plan.branch}
                onToggleApp={(included) =>
                  setDraft((current) =>
                    toggleAppStackStartApp(current, plan, entry.member.app, included),
                  )
                }
                onChange={setDraft}
              />
            ))}
          </GroupedSection>
        )}
        {worktrees === null ? null : (
          <View key="worktrees" layout={{ gap: 12 }}>
            <Note>{m(msg("Start creates the missing worktrees first."))}</Note>
            <Button
              icon="folder"
              fullWidth
              label={
                pending === "worktrees"
                  ? m(msg("Creating worktrees…"))
                  : m(msg("Create worktrees only"))
              }
              disabled={!actions.canManage || pending !== undefined}
              onPress={() => void actions.createWorktrees(worktrees)}
            />
          </View>
        )}
        {start === null || start.namespacePlaceholder === null ? null : (
          <GroupedSection key="namespace" title={m(msg("Kubernetes namespace"))}>
            <FieldRow
              key={start.namespacePlaceholder}
              placeholder={start.namespacePlaceholder}
              defaultValue={draft.namespace}
              onChange={(namespace) => setDraft((current) => ({ ...current, namespace }))}
            />
          </GroupedSection>
        )}
        <View key="start" layout={{ gap: 12 }}>
          {plan !== null && create === null ? (
            <Note>{m(msg("Check at least one app."))}</Note>
          ) : plan !== null && start?.namespacePlaceholder === null ? (
            <Note>{m(msg("Each app gets its own namespace."))}</Note>
          ) : null}
          {actions.deniedReason === null ? null : <Note>{actions.deniedReason}</Note>}
          <Button
            icon="play"
            tone="primary"
            fullWidth
            label={pending === "start" ? m(msg("Starting App Stack…")) : m(msg("Start App Stack"))}
            disabled={
              !actions.canManage ||
              !backend.enabled ||
              planLoading ||
              create === null ||
              pending !== undefined
            }
            onPress={() => void submit()}
          />
        </View>
      </ScrollPage>
    </View>
  );
}

function BundleMember(props: {
  readonly entry: AppStackStartMember;
  readonly branch: string;
  readonly onToggleApp: (included: boolean) => void;
  readonly onChange: (update: (draft: AppStackStartDraft) => AppStackStartDraft) => void;
}) {
  const m = useMessages();
  const { member, own, selected, services } = props.entry;
  return (
    <View>
      <ToggleRow
        title={member.app}
        description={appStackBundleMemberDescription(
          member,
          { own, selected, branch: props.branch },
          m,
        )}
        value={selected}
        disabled={own}
        onChange={props.onToggleApp}
      />
      {selected ? (
        <View layout={{ paddingLeft: 20 }}>
          {services.map((service) => (
            <ToggleRow
              key={service.name}
              title={service.name}
              value={service.included}
              disabled={service.locked}
              onChange={(included) =>
                props.onChange((draft) =>
                  toggleAppStackStartService(draft, member.app, service.name, included),
                )
              }
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
