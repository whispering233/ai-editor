import { describe, expect, it } from "vitest";

import type { Db } from "../connection.js";
import { runMigrations } from "../queries/migration.js";
import { getUserVersion, SCHEMA_VERSION } from "../schema.js";
import {
  ANNOTATION_V17_DDL,
  entityCount,
  legacyDbAt,
  tableStructure,
  tempDb,
  seedEntityRow,
} from "../test-support/index.js";

const T1 = "2026-12-08T10:00:00Z";

const V17_COLUMNS = [
  "id",
  "chapter_id",
  "quote",
  "body",
  "author",
  "status",
  "created_at",
  "updated_at",
] as const;

let db: Db;
const temp = tempDb("ai-editor-db-migration-018-");

function createV17Db(path: string): Db {
  return legacyDbAt(temp, {
    path,
    version: 17,
    exec: ["DROP TABLE IF EXISTS annotation_records", ANNOTATION_V17_DDL],
    seed: (d) => {
      d.prepare(
        `INSERT INTO annotation_records (id, chapter_id, quote, body, author, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run("ann-old", "ch-1", "他推开门", "旧意见", "ai", "open", T1, T1);
      seedEntityRow(d, { id: "char-1", type: "character", name: "旧角色", time: T1 });
    },
  });
}

function columnInfo(d: Db) {
  return tableStructure(d, "annotation_records").columns;
}

describe("迁移 018（v17 → v18：段落批注 kind 列）", () => {
  it("v17 库前向迁移：kind 追加为末列、旧行回填 general", () => {
    db = createV17Db(temp.dbPath);
    expect(columnInfo(db).map((c) => c.name)).toEqual([...V17_COLUMNS]);

    const { applied } = runMigrations(db, { dbPath: temp.dbPath });
    expect(applied.map((m) => m.version)).toEqual([18]);
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

    const columns = columnInfo(db);
    expect(columns.map((c) => c.name)).toEqual([...V17_COLUMNS, "kind"]);
    expect(columns[columns.length - 1]).toMatchObject({
      name: "kind",
      type: "TEXT",
      notNull: true,
      defaultValue: "'general'",
    });

    const old = db.prepare("SELECT kind FROM annotation_records WHERE id = 'ann-old'").get() as { kind: string };
    expect(old.kind).toBe("general");
    expect(entityCount(db)).toBe(1);
  });
});
