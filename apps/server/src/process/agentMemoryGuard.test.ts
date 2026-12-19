import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { killRunawayProcess } from "./agentMemoryGuard.ts";

const GiB = 1024 ** 3;
const SERVER = process.pid;

const check = Effect.fnUntraced(function* (input: {
  readonly high: string;
  readonly anonymous: number;
  readonly processes: Readonly<Record<number, number>>;
  readonly kill?: (pid: number) => void;
}) {
  const cgroup = "/sys/fs/cgroup/system.slice/code.service";
  const files = new Map([
    ["/proc/self/cgroup", "0::/system.slice/code.service\n"],
    [`${cgroup}/memory.high`, `${input.high}\n`],
    [`${cgroup}/memory.stat`, `anon ${input.anonymous}\nfile ${90 * GiB}\n`],
    // 999999 exited between the two reads.
    [`${cgroup}/cgroup.procs`, `${[...Object.keys(input.processes), 999999].join("\n")}\n`],
    ...Object.entries(input.processes).map(
      ([pid, bytes]) =>
        [`/proc/${pid}/status`, `Name:\tnode\nRssAnon:\t${bytes / 1024} kB\n`] as const,
    ),
  ]);
  const killed: Array<number> = [];
  const result = yield* killRunawayProcess(input.kill ?? ((pid) => void killed.push(pid))).pipe(
    Effect.provideService(
      FileSystem.FileSystem,
      FileSystem.makeNoop({ readFileString: (path) => Effect.succeed(files.get(path) ?? "") }),
    ),
  );
  return { result, killed };
});

describe("killRunawayProcess", () => {
  it.effect("kills the process that filled the limit, not the agents beside it", () =>
    Effect.gen(function* () {
      const { result, killed } = yield* check({
        high: String(36 * GiB),
        anonymous: 37 * GiB,
        processes: { [SERVER]: GiB, 4000001: 34 * GiB, 4000002: GiB / 4 },
      });
      assert.isTrue(result);
      assert.deepEqual(killed, [4000001]);
    }),
  );

  it.effect("kills nothing below the limit, however large the page cache", () =>
    Effect.gen(function* () {
      const { killed } = yield* check({
        high: String(36 * GiB),
        anonymous: 30 * GiB,
        processes: { 4000001: 29 * GiB },
      });
      assert.deepEqual(killed, []);
    }),
  );

  it.effect("kills nothing without a limit", () =>
    Effect.gen(function* () {
      const { killed } = yield* check({
        high: "max",
        anonymous: 100 * GiB,
        processes: { 4000001: 99 * GiB },
      });
      assert.deepEqual(killed, []);
    }),
  );

  it.effect("never kills the server, nor ordinary processes that add up to the limit", () =>
    Effect.gen(function* () {
      const { killed } = yield* check({
        high: String(36 * GiB),
        anonymous: 36 * GiB,
        processes: { [SERVER]: 20 * GiB, 4000001: 8 * GiB, 4000002: 8 * GiB },
      });
      assert.deepEqual(killed, []);
    }),
  );

  it.effect("goes on when the process cannot be killed", () =>
    Effect.gen(function* () {
      const { result } = yield* check({
        high: String(36 * GiB),
        anonymous: 36 * GiB,
        processes: { 4000001: 34 * GiB },
        kill: () => {
          throw new Error("EPERM");
        },
      });
      assert.isFalse(result);
    }),
  );
});
