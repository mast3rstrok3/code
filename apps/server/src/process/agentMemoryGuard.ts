import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

const CGROUP_ROOT = "/sys/fs/cgroup";
const CHECK_INTERVAL = "2 seconds";
// A killed process needs time to give its memory back before the next reading counts.
const SETTLE_INTERVAL = "10 seconds";
const TRIGGER_SHARE = 0.9;
const RUNAWAY_SHARE = 0.25;

const numberIn = (text: string, pattern: RegExp) => {
  const value = pattern.exec(text)?.[1];
  return value === undefined ? undefined : Number(value);
};

/**
 * `memory.high` never kills: once anonymous memory fills it, the kernel stalls the whole cgroup,
 * the server included. Kills the process that filled it, and none when many ordinary ones did.
 */
export const killRunawayProcess = Effect.fn("agentMemoryGuard.killRunawayProcess")(function* (
  kill: (pid: number) => void = (pid) => process.kill(pid, "SIGKILL"),
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const read = (path: string) =>
    fileSystem.readFileString(path).pipe(Effect.orElseSucceed(() => ""));

  const path = /^0::(\/.*)$/m.exec(yield* read("/proc/self/cgroup"))?.[1];
  if (path === undefined) return false;
  const cgroup = `${CGROUP_ROOT}${path.replace(/\/$/, "")}`;
  // "max" when unset.
  const high = numberIn(yield* read(`${cgroup}/memory.high`), /^(\d+)$/m);
  if (high === undefined || high === 0) return false;
  // Page cache is reclaimed at the limit; only anonymous memory stays.
  const anonymous = numberIn(yield* read(`${cgroup}/memory.stat`), /^anon (\d+)$/m) ?? 0;
  if (anonymous < high * TRIGGER_SHARE) return false;

  const pids = (yield* read(`${cgroup}/cgroup.procs`))
    .split("\n")
    .map(Number)
    .filter((pid) => pid > 0 && pid !== process.pid);
  const processes = yield* Effect.forEach(
    pids,
    (pid) =>
      read(`/proc/${pid}/status`).pipe(
        Effect.map((status) => ({
          pid,
          name: /^Name:\s*(.*)$/m.exec(status)?.[1] ?? "",
          bytes: (numberIn(status, /^RssAnon:\s*(\d+) kB$/m) ?? 0) * 1024,
        })),
      ),
    { concurrency: 8 },
  );
  const largest = processes.reduce<(typeof processes)[number] | undefined>(
    (found, candidate) =>
      found === undefined || candidate.bytes > found.bytes ? candidate : found,
    undefined,
  );
  if (largest === undefined || largest.bytes < high * RUNAWAY_SHARE) return false;

  const killed = yield* Effect.sync(() => {
    try {
      kill(largest.pid);
      return true;
    } catch {
      return false;
    }
  });
  yield* Effect.logWarning(
    killed
      ? "Killed a process that filled the server's memory limit"
      : "Could not kill a process that filled the server's memory limit",
    { ...largest, anonymous, high },
  );
  return killed;
});

export const run = killRunawayProcess().pipe(
  Effect.flatMap((killed) => Effect.sleep(killed ? SETTLE_INTERVAL : CHECK_INTERVAL)),
  Effect.forever,
);
