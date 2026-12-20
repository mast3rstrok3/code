import { appStackStatusLabel, appStackTone } from "@t3tools/client-runtime/app-stack-presentation";
import type { AppStackStatus } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { APP_STACK_TONE_DOT_CLASS } from "./appStackPresentation";

/** The thread's App Stack in the floating control, beside the device and browser previews. */
export function AppStackPreviewButton(props: {
  readonly status: AppStackStatus;
  readonly onPress: () => void;
  readonly compact?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const label = gt`App Stack ${{ status: appStackStatusLabel(props.status, m) }}`;
  const compact = props.compact ?? true;
  const dot = cn("size-2 rounded-full", APP_STACK_TONE_DOT_CLASS[appStackTone(props.status)]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={gt`Opens this thread's App Stack`}
      onPress={props.onPress}
      className={
        compact
          ? "size-11 shrink-0 items-center justify-center rounded-full active:bg-subtle"
          : "h-11 shrink-0 flex-row items-center justify-center gap-2 rounded-full px-4 active:bg-subtle"
      }
    >
      <SymbolView name="server.rack" size={20} tintColorClassName="accent-icon" type="monochrome" />
      {compact ? (
        <View className={cn("absolute right-2 top-2", dot)} />
      ) : (
        <>
          <View className={dot} />
          <AppText className="font-t3-medium text-xs text-foreground">{label}</AppText>
        </>
      )}
    </Pressable>
  );
}
