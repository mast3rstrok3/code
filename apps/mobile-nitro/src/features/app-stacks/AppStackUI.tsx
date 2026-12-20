import { type AppStackTone, appStackTone } from "@t3tools/client-runtime/app-stack-presentation";
import type { AppStackStatus } from "@t3tools/contracts";
import { msg } from "gt-i18n";
import type { ReactNode } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { type Theme, useTheme } from "../../ui/theme.ts";
import type { AppStackActions } from "./useAppStackActions.ts";

function toneColor(theme: Theme, tone: AppStackTone) {
  switch (tone) {
    case "running":
      return theme.online;
    case "transitioning":
      return theme.working;
    case "error":
      return theme.danger;
    case "stopped":
      return theme.tertiary;
  }
}

export function AppStackStatusDot(props: { readonly status: AppStackStatus }) {
  const theme = useTheme();
  return (
    <View
      layout={{ width: 8, height: 8 }}
      style={{ background: toneColor(theme, appStackTone(props.status)), cornerRadius: 4 }}
    />
  );
}

export function AppStackSpinner() {
  return (
    <View layout={{ alignItems: "center", paddingTop: 40, paddingBottom: 40 }}>
      <ActivityIndicator />
    </View>
  );
}

export function AppStackNotice(props: {
  readonly message: string;
  readonly tone?: "danger";
  readonly onDismiss?: () => void;
  readonly action?: ReactNode;
}) {
  const theme = useTheme();
  const danger = props.tone === "danger";
  return (
    <View
      layout={{ gap: 10, paddingLeft: 16, paddingRight: 8, paddingTop: 12, paddingBottom: 12 }}
      style={{ background: danger ? theme.dangerBackground : theme.groupedCard, cornerRadius: 20 }}
    >
      <View layout={{ flexDirection: "row", gap: 10 }}>
        <Icon
          name={danger ? "exclamationmark.triangle" : "info.circle"}
          size={18}
          color={danger ? theme.danger : theme.icon}
        />
        <Text
          fontSize={14}
          color={danger ? theme.danger : theme.foreground}
          numberOfLines={0}
          layout={{ flex: 1, paddingRight: 8 }}
        >
          {props.message}
        </Text>
        {props.onDismiss === undefined ? null : (
          <Pressable
            onPress={props.onDismiss}
            layout={{ width: 32, height: 24, alignItems: "center" }}
          >
            <Icon name="xmark" size={14} color={theme.secondary} />
          </Pressable>
        )}
      </View>
      {props.action}
    </View>
  );
}

/** The last action's failure and what a start reported, above an App Stack page. */
export function AppStackActionNotices(props: { readonly actions: AppStackActions }) {
  const m = useMessages();
  const { error, notice, dismissError, dismissNotice, openUrl } = props.actions;
  const url = notice?.url ?? null;
  return (
    <View layout={{ gap: 12 }}>
      {error === null ? null : (
        <AppStackNotice tone="danger" message={error} onDismiss={dismissError} />
      )}
      {notice === null ? null : (
        <AppStackNotice
          message={notice.message}
          onDismiss={dismissNotice}
          {...(url === null
            ? {}
            : {
                action: (
                  <Button
                    compact
                    icon="globe"
                    label={m(msg("Open preview"))}
                    onPress={() => void openUrl(url)}
                  />
                ),
              })}
        />
      )}
    </View>
  );
}
