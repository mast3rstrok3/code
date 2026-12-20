import type {
  AppStackAutoCreateInput,
  AppStackBundlePlan,
  AppStackBundlePlanMember,
  AppStackCreateBundleWorktreesInput,
  AppStackOmittedServices,
  AppStackVariant,
} from "@t3tools/contracts";
import {
  appStackDisplayName,
  deriveAppStackNamespaceFromPath,
  normalizeKubernetesNamespace,
} from "@t3tools/shared/appStack";

import { normalizeStackWorktreePath } from "./appStackLogs.ts";
import {
  appStackStartShape,
  defaultAppStackBundleSelection,
  missingAppStackBundleMembers,
} from "./appStackPanel.ts";

/** What the user entered in the mobile clients' New Stack form. */
export interface AppStackStartDraft {
  readonly worktreePath: string;
  readonly variant: AppStackVariant;
  readonly namespace: string;
  /** Null until a box is toggled, so the plan's default applies once it loads. */
  readonly apps: ReadonlySet<string> | null;
  readonly omitted: AppStackOmittedServices;
}

export function appStackStartDraft(worktreePath: string): AppStackStartDraft {
  return { worktreePath, variant: "dev", namespace: "", apps: null, omitted: {} };
}

/** The app and service choices belong to one contract, so another path or variant drops them. */
export function retargetAppStackStart(
  draft: AppStackStartDraft,
  target: { readonly worktreePath?: string; readonly variant?: AppStackVariant },
): AppStackStartDraft {
  return { ...draft, ...target, apps: null, omitted: {} };
}

export function toggleAppStackStartApp(
  draft: AppStackStartDraft,
  plan: AppStackBundlePlan,
  app: string,
  included: boolean,
): AppStackStartDraft {
  const apps = new Set(draft.apps ?? defaultAppStackBundleSelection(plan));
  if (included) apps.add(app);
  else apps.delete(app);
  return { ...draft, apps };
}

export function toggleAppStackStartService(
  draft: AppStackStartDraft,
  app: string,
  service: string,
  included: boolean,
): AppStackStartDraft {
  const services = new Set(draft.omitted[app] ?? []);
  if (included) services.delete(service);
  else services.add(service);
  return { ...draft, omitted: { ...draft.omitted, [app]: [...services].sort() } };
}

export interface AppStackStartMember {
  readonly member: AppStackBundlePlanMember;
  /** The worktree's own app, which always runs. */
  readonly own: boolean;
  readonly selected: boolean;
  readonly services: ReadonlyArray<{
    readonly name: string;
    readonly included: boolean;
    /** The controller refuses an app with every service left out. */
    readonly locked: boolean;
  }>;
}

export interface AppStackStart {
  readonly members: ReadonlyArray<AppStackStartMember>;
  readonly missingWorktrees: ReadonlyArray<AppStackBundlePlanMember>;
  /** Null when each app of a bundle gets its own namespace, so there is none to name. */
  readonly namespacePlaceholder: string | null;
  /** Null when nothing can start: no path, or a platform worktree with no app checked. */
  readonly create: AppStackAutoCreateInput | null;
  readonly createWorktrees: AppStackCreateBundleWorktreesInput | null;
}

/** Resolves a draft against its bundle plan into what the form shows and what it sends. */
export function resolveAppStackStart(
  draft: AppStackStartDraft,
  plan: AppStackBundlePlan | null,
  branch: string | null,
): AppStackStart {
  const typedPath = draft.worktreePath.trim();
  const worktreePath = typedPath === "" ? null : normalizeStackWorktreePath(typedPath);
  const selection = draft.apps ?? defaultAppStackBundleSelection(plan);
  const shape = appStackStartShape(plan, selection, draft.omitted);
  const missingWorktrees = missingAppStackBundleMembers(plan, selection);
  const bundled = plan?.platform === true || (shape?.bundle.length ?? 0) > 0;
  const derivedNamespace =
    worktreePath === null ? null : deriveAppStackNamespaceFromPath(worktreePath, draft.variant);
  const typedNamespace = draft.namespace.trim();
  return {
    members: (plan?.members ?? []).map((member) => {
      const own = member.app === plan?.app;
      const omitted = draft.omitted[member.app] ?? [];
      const services = member.services ?? [];
      const includedCount = services.filter((service) => !omitted.includes(service)).length;
      return {
        member,
        own,
        selected: own || selection.has(member.app),
        services: services.map((name) => {
          const included = !omitted.includes(name);
          return { name, included, locked: included && includedCount === 1 };
        }),
      };
    }),
    missingWorktrees,
    namespacePlaceholder: bundled ? null : derivedNamespace,
    create:
      worktreePath === null || shape === null
        ? null
        : {
            worktreePath,
            displayName: appStackDisplayName(worktreePath, branch),
            gitBranch: branch,
            namespace:
              bundled || typedNamespace === ""
                ? derivedNamespace
                : normalizeKubernetesNamespace(typedNamespace),
            variant: draft.variant,
            ...(shape.bundle.length > 0 ? { bundle: [...shape.bundle] } : {}),
            ...(shape.omitServices === undefined ? {} : { omitServices: shape.omitServices }),
          },
    createWorktrees:
      worktreePath === null || missingWorktrees.length === 0
        ? null
        : {
            worktreePath,
            gitBranch: branch,
            variant: draft.variant,
            bundle: missingWorktrees.map((member) => member.app),
          },
  };
}
