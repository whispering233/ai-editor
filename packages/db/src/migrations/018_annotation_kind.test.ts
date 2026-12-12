import { beforeEach, describe, expect, it } from "vitest";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { runMigrations } from "../queries/migration.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { entityCount, tableStructure, tempDb, type TableStructure } from "../test-support/index.js";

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

const V17_ANNOTATION_DDL = `
CREATE TABLE annotation_records (
  id         TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL,
  quote      TEXT NOT NULL,
  body       TEXT NOT NULL,
  author     TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);`;

let db: Db;
const temp = tempDb("ai-editor-db-migration-018-");

function createV17Db(path: string): Db {
  const d = temp.track(openDatabase(path));
  d.exec("DROP TABLE IF EXISTS annotation_records;");
  d.exec(V17_ANNOTATION_DDL);
  d.prepare(
    `INSERT INTO annotation_records (id, chapter_id, quote, body, author, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run("ann-old", "ch-1", "他推开门", "旧意见", "ai", "open", T1, T1);
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1",
    "character",
    "旧角色",
    T1,
    T1,
  );
  setUserVersion(d, 17);
  return d;
}

function columnInfo(d: Db): TableStructure["columns"] {
  return tableStructure(d, "annotation_records").columns;
}

beforeEach(() => {
  db = temp.open();
});

describe("迁移 018（v17 → v18：段落批注 kind 列）", () => {
  it("v17 库前向迁移：kind 追加为末列、旧行回填 general、重复执行幂等", () => {
    closeDatabase(db);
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

    expect(runMigrations(db, { dbPath: temp.dbPath }).applied).toEqual([]);
    setUserVersion(db, 17);
    expect(() => runMigrations(db, { dbPath: temp.dbPath })).not.toThrow();
    expect(columnInfo(db).filter((c) => c.name === "kind")).toHaveLength(1);
    expect(entityCount(db)).toBe(1);
  });
});
