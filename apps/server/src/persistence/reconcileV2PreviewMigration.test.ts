import { assert, describe, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";

import { type MigrationEntry, migrationEntries } from "./Migrations.ts";
import { reconcileV2PreviewMigration } from "./reconcileV2PreviewMigration.ts";

// Published upstream previews use upstream IDs. Fork ledger upgrades have their own migration tests.
// Upstream 63 (DropUnusedV1Projections) is not registered in the fork, so previews skip it.
const upstreamIds = new Map([
  [87, 44],
  [88, 45],
  [89, 46],
  [90, 47],
  [91, 48],
  [92, 49],
  [93, 50],
  [94, 51],
  [96, 52],
  [97, 53],
  [99, 54],
  [102, 55],
  [103, 56],
  [104, 57],
  [105, 58],
  [107, 59],
  [109, 60],
  [110, 61],
  [111, 62],
  [112, 64],
  [113, 65],
  [114, 66],
  [115, 67],
  [118, 68],
  [119, 69],
  [120, 70],
  [121, 71],
  [122, 72],
  [123, 73],
  [124, 74],
  [125, 75],
  [126, 76],
  [127, 77],
  [128, 78],
  [129, 79],
  [130, 80],
  [131, 81],
  [132, 82],
  [133, 83],
  [134, 84],
  [135, 85],
  [136, 86],
  [137, 87],
  [138, 88],
  [139, 89],
  [140, 90],
  [141, 91],
  [142, 92],
  [143, 93],
  [144, 94],
  [145, 95],
  [146, 96],
  [147, 97],
  [148, 98],
  [149, 99],
  [150, 100],
  [151, 101],
  [152, 102],
  [153, 103],
  [154, 104],
  [155, 105],
  [156, 106],
  [157, 107],
  [158, 108],
  [159, 109],
  [160, 110],
  [161, 111],
  [162, 112],
  [163, 113],
  [164, 114],
  [165, 115],
  [166, 116],
  [167, 117],
  [168, 118],
  [169, 119],
  [170, 120],
  [171, 121],
  [172, 122],
  [173, 123],
  [174, 124],
  [175, 125],
  [176, 126],
  [177, 127],
  [178, 128],
  [179, 129],
  [180, 130],
  [181, 131],
  [182, 132],
  [183, 133],
  [184, 134],
  [185, 135],
  [186, 136],
  [187, 137],
  [188, 138],
  [189, 139],
  [190, 140],
  [191, 141],
  [192, 142],
  [193, 143],
  [194, 144],
  [195, 145],
  [196, 146],
  [197, 147],
  [198, 148],
  [199, 149],
  [200, 150],
  [201, 151],
  [202, 152],
  [203, 153],
  [204, 154],
  [205, 155],
  [206, 156],
  [207, 157],
  [208, 158],
  [209, 159],
  [210, 160],
  [211, 161],
  [212, 162],
  [213, 163],
  [214, 164],
  [215, 165],
  [216, 166],
  [217, 167],
  [218, 168],
  [219, 169],
  [220, 170],
  [221, 171],
  [222, 172],
  [223, 173],
  [224, 174],
  [225, 175],
  [226, 176],
  [227, 177],
]);
const previewEntries = migrationEntries
  .filter(([id]) => id <= 43 || upstreamIds.has(id))
  .map(([id, name, load]) => [upstreamIds.get(id) ?? id, name, load] as const)
  .sort(([left], [right]) => left - right);
const migrationManifest = previewEntries.map(([id, name]) => [id, name] as const);
const runMigrations = Effect.fn("runPreviewMigrations")(function* ({
  toMigrationInclusive,
}: { toMigrationInclusive?: number } = {}) {
  const reconciled =
    toMigrationInclusive === undefined || toMigrationInclusive >= 55
      ? yield* reconcileV2PreviewMigration()
      : [];
  const executed = yield* Migrator.make({})({
    loader: Effect.succeed(
      previewEntries
        .filter(([id]) => toMigrationInclusive === undefined || id <= toMigrationInclusive)
        .map(([id, name, load]: MigrationEntry) => [id, name, Effect.promise(load)] as const),
    ),
  });
  return [...reconciled, ...executed];
});
import PullRequestFilesViewed from "./Migrations/053_PullRequestFilesViewed.ts";
import RemoveRedundantProjectionIndexes from "./Migrations/056_RemoveRedundantProjectionIndexes.ts";
import OrchestrationV2 from "./Migrations/055_OrchestrationV2.ts";

const seedPreview = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* runMigrations({ toMigrationInclusive: 52 });
  yield* Migrator.make({})({
    loader: Migrator.fromRecord({ "53_OrchestrationV2": OrchestrationV2 }),
  });
  yield* sql`
    INSERT INTO orchestration_v2_legacy_imports
      (thread_id, source_updated_at, shell_imported_at, transcript_imported_at, imported_message_count)
    VALUES ('preview-thread', '2026-09-15', '2026-09-15', '2026-09-16', 42)
  `;
  yield* sql`
    UPDATE effect_sql_migrations SET created_at = '2026-09-15 00:00:00' WHERE migration_id = 53
  `;
});

describe("V2 preview upgrade", () => {
  it.effect("upgrades a published preview without replaying V2 or losing import progress", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* seedPreview;
      const imports = yield* sql`SELECT * FROM orchestration_v2_legacy_imports`;
      // The preview ran V2 as migration 53. The upgrade renumbers it to 55 and runs the rest.
      assert.deepStrictEqual(
        yield* runMigrations(),
        migrationManifest.filter(([id]) => id >= 53 && id !== 55),
      );
      assert.deepStrictEqual(yield* runMigrations(), []);
      assert.deepStrictEqual(yield* sql`SELECT * FROM orchestration_v2_legacy_imports`, imports);
      const history = yield* sql<{ readonly migration_id: number; readonly name: string }>`
        SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id
      `;
      assert.deepStrictEqual(
        history.map((row) => [row.migration_id, row.name] as const),
        migrationManifest,
      );
      assert.deepStrictEqual(
        yield* sql`SELECT created_at FROM effect_sql_migrations WHERE migration_id = 55`,
        [{ created_at: "2026-09-15 00:00:00" }],
      );
      yield* sql`
        INSERT INTO pull_request_files_viewed
          (provider, host, repository, number, viewer, path, revision, viewed_at)
        VALUES ('github', 'github.com', 'owner/repo', 1, 'viewer', 'file.ts', 'revision', '2026-09-17')
      `;
      assert.strictEqual((yield* sql`SELECT * FROM pull_request_files_viewed`).length, 1);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect.each([true])("upgrades preview migration 54 with index cleanup %s", (withIndexes) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 52 });
      yield* Migrator.make({})({
        loader: Migrator.fromRecord({
          "53_PullRequestFilesViewed": PullRequestFilesViewed,
          "54_OrchestrationV2": OrchestrationV2,
          ...(withIndexes
            ? { "55_RemoveRedundantProjectionIndexes": RemoveRedundantProjectionIndexes }
            : {}),
        }),
      });
      yield* runMigrations();
      assert.deepStrictEqual(yield* runMigrations(), []);
      const history = yield* sql<{
        readonly migration_id: number;
        readonly name: string;
      }>`SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id`;
      assert.deepStrictEqual(
        history.map((row) => [row.migration_id, row.name] as const),
        migrationManifest,
      );
      const columns = yield* sql<{
        readonly name: string;
      }>`PRAGMA table_info(projection_threads)`;
      assert.ok(columns.some((column) => column.name === "auto_settle_disabled_at"));
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );
});
