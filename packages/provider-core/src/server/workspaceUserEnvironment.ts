import * as Context from "effect/Context";

/**
 * The thread owner's credentials and tools, provided by the server for one provider launch.
 * Never persist this value in a session or event.
 */
export const WorkspaceUserEnvironment = Context.Reference<NodeJS.ProcessEnv>(
  "t3/WorkspaceUserEnvironment",
  { defaultValue: () => ({}) },
);

export const WORKSPACE_USER_PATH_PREFIX = "T3CODE_WORKSPACE_USER_PATH_PREFIX";

function mergePathEntries(
  preferred: string | undefined,
  fallback: string | undefined,
  delimiter = ":",
): string | undefined {
  const combined = [
    ...(preferred ? preferred.split(delimiter) : []),
    ...(fallback ? fallback.split(delimiter) : []),
  ].filter((entry, index, all) => entry.length > 0 && all.indexOf(entry) === index);
  return combined.length > 0 ? combined.join(delimiter) : undefined;
}

/** Layers the thread owner's environment over a provider's, prepending the owner's tools to PATH. */
export function withWorkspaceUserEnvironment(
  base: NodeJS.ProcessEnv,
  owner: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const { [WORKSPACE_USER_PATH_PREFIX]: prefix, ...rest } = owner;
  if (!prefix) return { ...base, ...rest };
  const existingPath = base.PATH ?? rest.PATH;
  const mergedPath = mergePathEntries(prefix, existingPath);
  return { ...base, ...rest, ...(mergedPath !== undefined ? { PATH: mergedPath } : {}) };
}

/** Merges a thread overlay onto a base environment without losing base PATH entries. */
export function mergeWorkspaceEnvironment(
  base: NodeJS.ProcessEnv,
  overlay: NodeJS.ProcessEnv | undefined,
): NodeJS.ProcessEnv {
  if (overlay === undefined) return base;
  const mergedPath = mergePathEntries(overlay.PATH, base.PATH);
  return {
    ...base,
    ...overlay,
    ...(mergedPath !== undefined ? { PATH: mergedPath } : {}),
  };
}
