import type { AppStackTone } from "@t3tools/client-runtime/app-stack-presentation";
import type { AppStack, AppStackVariant } from "@t3tools/contracts";
import { appStackVariantForComposePath } from "@t3tools/shared/appStack";

export const APP_STACK_TONE_DOT_CLASS = {
  running: "bg-adaptive-emerald-600-400",
  transitioning: "bg-adaptive-sky-600-400",
  error: "bg-adaptive-rose-600-400",
  stopped: "bg-foreground-muted",
} as const satisfies Record<AppStackTone, string>;

export function appStackVariant(stack: AppStack): AppStackVariant {
  return stack.variant ?? appStackVariantForComposePath(stack.composePath);
}
