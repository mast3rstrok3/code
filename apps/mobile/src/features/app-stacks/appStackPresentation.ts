import type { AppStackTone } from "@t3tools/client-runtime/app-stack-presentation";

export const APP_STACK_TONE_DOT_CLASS = {
  running: "bg-adaptive-emerald-600-400",
  transitioning: "bg-adaptive-sky-600-400",
  error: "bg-adaptive-rose-600-400",
  stopped: "bg-foreground-muted",
} as const satisfies Record<AppStackTone, string>;
