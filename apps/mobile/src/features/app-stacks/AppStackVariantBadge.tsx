import type { AppStackVariant } from "@t3tools/contracts";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

export function AppStackVariantBadge(props: { readonly variant: AppStackVariant }) {
  const prod = props.variant === "prod";
  return (
    <View
      className={cn(
        "shrink-0 rounded-full border px-2 py-0.5",
        prod ? "border-warning-border bg-warning" : "border-border bg-subtle",
      )}
    >
      <Text
        className={cn(
          "text-2xs font-t3-medium uppercase",
          prod ? "text-warning-foreground" : "text-foreground-muted",
        )}
      >
        {props.variant}
      </Text>
    </View>
  );
}
