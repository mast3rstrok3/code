import { useAtomValue } from "@effect/atom-react";
import {
  APP_REVIEW_SKILL_PROMPT,
  APP_REVIEW_STATUS_LABELS,
} from "@t3tools/client-runtime/app-review";
import { threadHandoffClosesComposer } from "@t3tools/client-runtime/state/peerLinks";
import {
  type AppReviewRecord,
  AuthOrchestrationOperateScope,
  isProviderNativeSubagentThread,
} from "@t3tools/contracts";
import { msg, part, plural } from "gt-i18n";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { View } from "nitro-ui-renderer";

import { type MessageResolver, useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { useThreadAppReviews } from "../../state/appReview.ts";
import { readComposerDraft } from "../../state/composerDrafts.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { environmentThreadShells } from "../../state/threads.ts";
import { Button } from "../../ui/Button.tsx";
import { GroupedRow, GroupedSection } from "../../ui/Grouped.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { queueComposerDraft } from "../thread/Composer.tsx";
import { returnToThread } from "../thread/git/threadGit.ts";
import { reviewStatusIcon } from "./appReviewPresentation.ts";

function reviewSubtitle(record: AppReviewRecord, resolve: MessageResolver): string {
  const status = resolve(APP_REVIEW_STATUS_LABELS[record.status]);
  const count = record.evidence.tests?.length ?? 0;
  if (count === 0) return status;
  return `${status} · ${resolve(
    msg`${plural({ count }, { one: part`${{ count }} test run`, other: part`${{ count }} test runs` })}`,
  )}`;
}

/** apps/mobile's AppReviewSheet: the App Reviews an agent ran on this thread, newest first. */
export function ThreadAppReviewScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const threadRef = useRoute().params as DetailRoutes["ThreadAppReview"];
  const { data, error } = useThreadAppReviews(threadRef);
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const hasComposer = useAtomValue(
    environmentThreadShells.quietThreadShellAtom(threadRef),
    (shell) =>
      shell !== null &&
      !isProviderNativeSubagentThread(shell.source) &&
      !threadHandoffClosesComposer(shell.handoff),
  );
  const newestFirst = (data ?? []).toReversed();
  const newest = newestFirst[0];
  const count = newestFirst.length;

  const askAgent = () => {
    const draft = readComposerDraft(`${threadRef.environmentId}:${threadRef.threadId}`).text;
    if (!draft.startsWith(APP_REVIEW_SKILL_PROMPT)) {
      queueComposerDraft(threadRef, `${APP_REVIEW_SKILL_PROMPT}${draft}`, "append");
    }
    returnToThread(navigation, threadRef);
  };

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{
          text: count > 1 ? m(msg`App Reviews · ${{ count }}`) : m(msg("App Review")),
          ...(newest === undefined ? {} : { subtitle: m(APP_REVIEW_STATUS_LABELS[newest.status]) }),
        }}
      />
      <ScrollPage gap={16} paddingTop={16} paddingBottom={24} paddingHorizontal={16}>
        {newest !== undefined ? (
          <GroupedSection key="reviews">
            {newestFirst.map((record, index) => {
              const status = reviewStatusIcon(theme, record.status);
              return (
                <GroupedRow
                  key={record.id}
                  icon={status.icon}
                  iconColor={status.color}
                  title={record.document.brief || m(msg`App Review ${{ number: count - index }}`)}
                  subtitle={reviewSubtitle(record, m)}
                  chevron
                  onPress={() =>
                    navigation.push("ThreadAppReviewDocument", {
                      environmentId: threadRef.environmentId,
                      threadId: threadRef.threadId,
                      reviewId: record.id,
                    })
                  }
                />
              );
            })}
          </GroupedSection>
        ) : data === null ? (
          <ListMessage
            key="pending"
            icon={error === null ? "ellipsis" : "exclamationmark.triangle"}
            title={
              error === null
                ? m(msg("Loading App Reviews…"))
                : m(msg("Couldn't load the App Reviews"))
            }
            {...(error === null ? {} : { detail: error })}
          />
        ) : (
          <View key="empty" layout={{ gap: 20 }}>
            <ListMessage
              icon="checkmark.circle"
              title={m(msg("No App Review yet"))}
              detail={m(
                msg(
                  "The agent runs the end-to-end tests, tries the app in the browser, and records what it sees here.",
                ),
              )}
            />
            {hasComposer && canOperate ? (
              <View layout={{ flexDirection: "row", justifyContent: "center" }}>
                <Button
                  tone="primary"
                  label={m(msg("Ask the agent for an App Review"))}
                  onPress={askAgent}
                />
              </View>
            ) : null}
          </View>
        )}
      </ScrollPage>
    </View>
  );
}
