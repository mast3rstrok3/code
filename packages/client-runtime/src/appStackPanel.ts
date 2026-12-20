import type {
  AppStack,
  AppStackAutoCreateResult,
  AppStackBundlePlan,
  AppStackBundlePlanMember,
  AppStackOmittedServices,
  AppStackPod,
  AppStackService,
} from "@t3tools/contracts";
import { normalizePreviewUrl } from "@t3tools/shared/preview";
import { appStackVariantForComposePath } from "@t3tools/shared/appStack";
import { type M, mSource, msg, part, plural } from "gt-i18n";

export function isProtectedAppStack(stack: AppStack): boolean {
  return stack.protected === true;
}

/**
 * Labels the protection toggle. A protected stack is the last one the
 * environment sheds under memory pressure, so the button says what pressing
 * it gives up.
 */
export function appStackProtectionAction(
  stack: AppStack,
  resolve: M = mSource,
): {
  readonly label: string;
  readonly ariaLabel: string;
  readonly nextProtected: boolean;
} {
  const stackName = stack.displayName?.trim() || stack.namespace || stack.id;
  return isProtectedAppStack(stack)
    ? {
        label: resolve(msg({ context: "App Stack badge" })`Protected`),
        ariaLabel: resolve(msg`Stop protecting ${{ stackName }} from automatic teardown`),
        nextProtected: false,
      }
    : {
        label: resolve(msg({ context: "verb, keeps an App Stack running" })`Protect`),
        ariaLabel: resolve(msg`Protect ${{ stackName }} from automatic teardown`),
        nextProtected: true,
      };
}

export interface PreviewCandidate {
  readonly serviceName: string;
  readonly url: string;
}

const PRIMARY_PREVIEW_SERVICE_NAMES = ["frontend-dev", "frontend", "web", "app"] as const;
const TRANSITIONING_STACK_STATUSES = new Set<AppStack["status"]>([
  "pending",
  "starting",
  "stopping",
]);

export function isTransitioningAppStackStatus(status: AppStack["status"]): boolean {
  return TRANSITIONING_STACK_STATUSES.has(status);
}

export interface AutoCreateNotice {
  readonly kind: "reserved" | "already-running" | "created-worktrees";
  readonly message: string;
  readonly url: string | null;
  readonly stackId: string | null;
}

export interface AppStackSelectionState {
  readonly checked: boolean;
  readonly indeterminate: boolean;
}

export interface AppStackDeleteFailure {
  readonly stack: AppStack;
  readonly message: string;
}

function stackUpdatedTime(stack: AppStack): number {
  const timestamp = Date.parse(stack.updatedAt);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function normalizeWorktreePath(value: string): string {
  const normalized = value.trim().replace(/\\/gu, "/").replace(/\/+$/gu, "");
  return normalized === "" ? "/" : normalized;
}

const stackVariant = (stack: AppStack) =>
  stack.variant ?? appStackVariantForComposePath(stack.composePath);

export function orderAppStacksForPanel(input: {
  readonly currentStack: AppStack | null | undefined;
  readonly listedStacks: ReadonlyArray<AppStack>;
  readonly currentWorktreePath: string;
}): AppStack[] {
  const currentPath = normalizeWorktreePath(input.currentWorktreePath);
  const ordered: AppStack[] = [];
  const seenIds = new Set<string>();

  if (input.currentStack) {
    ordered.push(input.currentStack);
    seenIds.add(input.currentStack.id);
  }

  // The by-worktree lookup answers for one variant; the same worktree's other
  // variant only ever arrives through the list, so keep it. A listed stack of
  // the current stack's own variant is a stale twin the lookup superseded.
  const currentVariant = input.currentStack ? stackVariant(input.currentStack) : null;
  for (const stack of input.listedStacks) {
    if (seenIds.has(stack.id)) continue;
    if (
      input.currentStack &&
      normalizeWorktreePath(stack.worktreePath) ===
        normalizeWorktreePath(input.currentStack.worktreePath) &&
      stackVariant(stack) === currentVariant
    ) {
      continue;
    }
    ordered.push(stack);
    seenIds.add(stack.id);
  }

  return ordered.sort((left, right) => {
    const leftCurrent = normalizeWorktreePath(left.worktreePath) === currentPath;
    const rightCurrent = normalizeWorktreePath(right.worktreePath) === currentPath;
    if (leftCurrent !== rightCurrent) return leftCurrent ? -1 : 1;
    return stackUpdatedTime(right) - stackUpdatedTime(left);
  });
}

export function reconcileAppStackIds(
  ids: ReadonlySet<string>,
  stacks: ReadonlyArray<AppStack>,
): Set<string> {
  const availableIds = new Set(stacks.map((stack) => stack.id));
  return new Set([...ids].filter((id) => availableIds.has(id)));
}

export function appStackSelectionState(
  selectedIds: ReadonlySet<string>,
  stacks: ReadonlyArray<AppStack>,
): AppStackSelectionState {
  if (stacks.length === 0) return { checked: false, indeterminate: false };
  const selectedCount = stacks.reduce(
    (count, stack) => count + (selectedIds.has(stack.id) ? 1 : 0),
    0,
  );
  return {
    checked: selectedCount === stacks.length,
    indeterminate: selectedCount > 0 && selectedCount < stacks.length,
  };
}

export const APP_STACK_STATUS_FILTERS = ["all", "running", "stopped", "error"] as const;
export type AppStackStatusFilter = (typeof APP_STACK_STATUS_FILTERS)[number];

// "running" also holds the transitional states so the three narrow filters partition the list.
export function appStackMatchesStatusFilter(
  stack: AppStack,
  filter: AppStackStatusFilter,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "stopped":
    case "error":
      return stack.status === filter;
    case "running":
      return stack.status !== "stopped" && stack.status !== "error";
  }
}

export function appStackStatusFilterCounts(
  stacks: ReadonlyArray<AppStack>,
): Record<AppStackStatusFilter, number> {
  const counts = { all: 0, running: 0, stopped: 0, error: 0 };
  for (const stack of stacks) {
    for (const filter of APP_STACK_STATUS_FILTERS) {
      if (appStackMatchesStatusFilter(stack, filter)) counts[filter] += 1;
    }
  }
  return counts;
}

/**
 * The ids a shift-click covers, anchor to target inclusive, in list order.
 * Without a visible anchor the click covers the target alone.
 */
export function appStackRangeIds(
  stacks: ReadonlyArray<AppStack>,
  anchorId: string | null,
  targetId: string,
): string[] {
  const targetIndex = stacks.findIndex((stack) => stack.id === targetId);
  if (targetIndex === -1) return [];
  const anchorIndex = anchorId === null ? -1 : stacks.findIndex((stack) => stack.id === anchorId);
  if (anchorIndex === -1) return [targetId];
  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return stacks.slice(start, end + 1).map((stack) => stack.id);
}

export function appStackBulkDeleteCopy(
  count: number,
  resolve: M = mSource,
): { readonly title: string; readonly message: string } {
  return {
    title: resolve(
      msg`${plural({ count }, { one: part`Delete ${{ count }} App Stack?`, other: part`Delete ${{ count }} App Stacks?` })}`,
    ),
    message: resolve(
      msg`${plural({ count }, { one: "This will remove its Kubernetes namespace.", other: "This will remove their Kubernetes namespaces." })}`,
    ),
  };
}

export function appStackBulkDeleteConfirmation(count: number): string {
  const { title, message } = appStackBulkDeleteCopy(count);
  return `${title}\n${message}`;
}

/**
 * Deletes each bundle once. The controller deletes a whole bundle with any
 * member, and parallel deletes of one bundle deadlock in its database.
 */
export async function deleteAppStacks(
  stacks: ReadonlyArray<AppStack>,
  deleteStack: (stack: AppStack) => Promise<string | null>,
): Promise<AppStackDeleteFailure[]> {
  const bundles = new Map<string, { readonly target: AppStack; readonly members: AppStack[] }>();
  for (const stack of stacks) {
    const key = stack.bundleId ?? stack.id;
    const bundle = bundles.get(key);
    if (bundle === undefined) bundles.set(key, { target: stack, members: [stack] });
    else bundle.members.push(stack);
  }
  const results = await Promise.all(
    Array.from(bundles.values(), async ({ target, members }) => ({
      members,
      message: await deleteStack(target),
    })),
  );
  return results.flatMap(({ members, message }) =>
    message === null ? [] : members.map((stack) => ({ stack, message })),
  );
}

export function appStackBulkDeleteFailureMessage(
  failures: ReadonlyArray<AppStackDeleteFailure>,
  totalCount: number,
  resolve: M = mSource,
): string | null {
  if (failures.length === 0) return null;
  const details = failures
    .map(({ stack, message }) => `${stack.displayName?.trim() || stack.id}: ${message}`)
    .join("; ");
  const failed = failures.length;
  return resolve(
    msg`${plural({ total: totalCount }, { one: part`Failed to delete ${{ failed }} of ${{ total: totalCount }} App Stack. ${{ details }}`, other: part`Failed to delete ${{ failed }} of ${{ total: totalCount }} App Stacks. ${{ details }}` })}`,
  );
}

/** Informational (non-error) notice when auto-create returned an existing stack. */
export function autoCreateNotice(
  result: AppStackAutoCreateResult,
  resolve: M = mSource,
): AutoCreateNotice | null {
  const createdWorktreePaths = result.createdWorktreePaths ?? [];
  if (createdWorktreePaths.length > 0) {
    const count = createdWorktreePaths.length;
    const paths = createdWorktreePaths.join(", ");
    return {
      kind: "created-worktrees",
      message: resolve(
        msg`${plural({ count }, { one: part`Created a worktree for the bundle: ${{ paths }}`, other: part`Created worktrees for the bundle: ${{ paths }}` })}`,
      ),
      url: result.frontendUrl,
      stackId: result.stack?.id ?? null,
    };
  }
  if (result.created) return null;
  const message = result.message?.trim();
  if (result.reserved === true) {
    return {
      kind: "reserved",
      message:
        message ||
        resolve(msg("This branch is served by the standing deployment; no dev stack was created.")),
      url: result.frontendUrl,
      stackId: null,
    };
  }
  return {
    kind: "already-running",
    message:
      message ||
      resolve(
        msg("An app stack for this worktree is already running; showing the existing stack."),
      ),
    url: result.frontendUrl,
    stackId: result.stack?.id ?? null,
  };
}

/** What creating a bundle's worktrees alone reports: the paths, or that none were missing. */
export function createdWorktreesNotice(
  paths: ReadonlyArray<string>,
  resolve: M = mSource,
): AutoCreateNotice {
  const count = paths.length;
  const list = paths.join(", ");
  return {
    kind: "created-worktrees",
    message:
      count === 0
        ? resolve(msg("Every checked app already has a worktree on this branch."))
        : resolve(
            msg`${plural({ count }, { one: part`Created a worktree: ${{ list }}`, other: part`Created worktrees: ${{ list }}` })}`,
          ),
    url: null,
    stackId: null,
  };
}

export function shouldPollAppStacks(
  currentStack: AppStack | null | undefined,
  listedStacks: ReadonlyArray<AppStack>,
): boolean {
  return (
    (currentStack !== null &&
      currentStack !== undefined &&
      isTransitioningAppStackStatus(currentStack.status)) ||
    listedStacks.some((stack) => isTransitioningAppStackStatus(stack.status))
  );
}

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function serviceLookupKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, "-")
    .replace(/-+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

function stripReplicaSetHash(value: string): string {
  return value.replace(/-[a-z0-9]{8,10}$/u, "");
}

export function normalizePreviewHref(rawUrl: string | null | undefined): string | null {
  const trimmedUrl = nonEmpty(rawUrl);
  if (trimmedUrl === null) return null;
  try {
    return normalizePreviewUrl(trimmedUrl);
  } catch {
    return null;
  }
}

function collectPreviewCandidates(stack: AppStack): readonly PreviewCandidate[] {
  const candidates: PreviewCandidate[] = [];
  const seen = new Set<string>();
  const previewUrls = stack.previewUrls ?? {};

  const addCandidate = (serviceName: string, url: string | null | undefined) => {
    const href = normalizePreviewHref(url);
    if (href === null) return;
    const key = `${serviceName}\u0000${href}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ serviceName, url: href });
  };

  for (const service of stack.services ?? []) {
    addCandidate(service.name, service.previewUrl);
    addCandidate(service.name, previewUrls[service.name]);
  }
  for (const [serviceName, url] of Object.entries(previewUrls)) {
    addCandidate(serviceName, url);
  }
  return candidates;
}

export function primaryPreviewForStack(stack: AppStack): PreviewCandidate | null {
  const candidates = collectPreviewCandidates(stack);
  for (const serviceName of PRIMARY_PREVIEW_SERVICE_NAMES) {
    const serviceKey = serviceLookupKey(serviceName);
    const candidate = candidates.find((item) => serviceLookupKey(item.serviceName) === serviceKey);
    if (candidate) return candidate;
  }
  return candidates[0] ?? null;
}

export function previewUrlForService(service: AppStackService, stack: AppStack): string | null {
  return (
    normalizePreviewHref(service.previewUrl) ??
    normalizePreviewHref(stack.previewUrls?.[service.name])
  );
}

function previewForServiceName(stack: AppStack, serviceName: string): PreviewCandidate | null {
  const serviceKey = serviceLookupKey(serviceName);
  return (
    collectPreviewCandidates(stack).find(
      (candidate) => serviceLookupKey(candidate.serviceName) === serviceKey,
    ) ?? null
  );
}

export function previewForPod(pod: AppStackPod, stack: AppStack): PreviewCandidate | null {
  const explicitUrl = normalizePreviewHref(pod.previewUrl);
  if (explicitUrl !== null) {
    return {
      serviceName: nonEmpty(pod.previewServiceName) ?? pod.containers[0]?.name ?? pod.name,
      url: explicitUrl,
    };
  }

  const candidates: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (value: string | null | undefined) => {
    const serviceName = nonEmpty(value);
    if (serviceName === null) return;
    const key = serviceLookupKey(serviceName);
    if (!key || seen.has(key)) return;
    seen.add(key);
    candidates.push(serviceName);
  };

  addCandidate(pod.previewServiceName);
  for (const container of pod.containers) {
    addCandidate(container.name);
  }
  if (pod.ownerName) {
    addCandidate(stripReplicaSetHash(pod.ownerName));
  }

  for (const serviceName of candidates) {
    const preview = previewForServiceName(stack, serviceName);
    if (preview !== null) return preview;
  }

  const podNameKey = serviceLookupKey(pod.name);
  for (const preview of collectPreviewCandidates(stack)) {
    const serviceKey = serviceLookupKey(preview.serviceName);
    if (podNameKey === serviceKey || podNameKey.startsWith(`${serviceKey}-`)) {
      return preview;
    }
  }

  return null;
}

/** The apps a bundled stack runs with, its own first; null for a standalone stack. */
export function appStackBundleApps(
  stack: AppStack,
  stacks: ReadonlyArray<AppStack>,
): ReadonlyArray<string> | null {
  if (!stack.bundleId) return null;
  const others = stacks.flatMap((member) =>
    member.bundleId === stack.bundleId && member.id !== stack.id && member.app ? [member.app] : [],
  );
  return stack.app ? [stack.app, ...others] : others;
}

/** Where a bundle-plan app runs when the stack starts, in the New Stack form. */
export function appStackBundleMemberDescription(
  member: AppStackBundlePlanMember,
  input: { readonly own: boolean; readonly selected: boolean; readonly branch: string },
  resolve: M = mSource,
): string {
  if (input.own) return resolve(msg("This worktree"));
  if (!input.selected) return resolve(msg("Standing dev copy"));
  if (member.found) return member.worktreePath ?? resolve(msg("Worktree on this branch"));
  const { branch } = input;
  const { baseBranch } = member;
  const path = member.worktreePath;
  return path
    ? resolve(
        msg`New worktree ${{ path }} from origin/${{ branch }}, else origin/${{ baseBranch }}`,
      )
    : resolve(msg`New worktree from origin/${{ branch }}, else origin/${{ baseBranch }}`);
}

/**
 * The apps checked before the user touches the list: every app for a
 * platform worktree, which starts only apps, and none besides its own for an
 * app worktree.
 */
export function defaultAppStackBundleSelection(
  plan: AppStackBundlePlan | null,
): ReadonlySet<string> {
  return new Set(plan?.platform === true ? plan.members.map((member) => member.app) : []);
}

/** The worktrees a start would create: checked apps with none on the branch. */
export function missingAppStackBundleMembers(
  plan: AppStackBundlePlan | null,
  selected: ReadonlySet<string>,
): ReadonlyArray<AppStackBundlePlanMember> {
  return (plan?.members ?? []).filter(
    (member) => !member.found && member.app !== plan?.app && selected.has(member.app),
  );
}

/**
 * What the New Stack form starts: the checked apps besides the worktree's own,
 * and the services left out of every app that runs. Null when a platform
 * worktree has no app checked, which the controller refuses.
 */
export function appStackStartShape(
  plan: AppStackBundlePlan | null,
  selected: ReadonlySet<string>,
  omitted: AppStackOmittedServices,
): {
  readonly bundle: ReadonlyArray<string>;
  readonly omitServices: AppStackOmittedServices | undefined;
} | null {
  if (plan === null) return { bundle: [], omitServices: undefined };
  const bundle = plan.members.flatMap((member) =>
    member.app !== plan.app && selected.has(member.app) ? [member.app] : [],
  );
  if (plan.platform === true && bundle.length === 0) return null;
  const running = new Set(plan.app === null ? bundle : [plan.app, ...bundle]);
  const omitServices = Object.fromEntries(
    Object.entries(omitted).flatMap(([app, services]) =>
      running.has(app) && services.length > 0 ? [[app, [...services].sort()] as const] : [],
    ),
  );
  return {
    bundle,
    omitServices: Object.keys(omitServices).length === 0 ? undefined : omitServices,
  };
}

/** The stacks a platform record started, in the order the controller lists them. */
export function appStackPlatformMembers(
  stack: AppStack,
  stacks: ReadonlyArray<AppStack>,
): ReadonlyArray<AppStack> {
  if (stack.platform !== true) return [];
  return stacks.filter((member) => member.bundleId === stack.id && member.id !== stack.id);
}
