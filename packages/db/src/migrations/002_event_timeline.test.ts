import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { join } from "node:path";

import type { Db } from "../connection.js";
import { closeDatabase } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { ensureSchemaCompatible, runMigrations } from "../queries/migration.js";
import { writeOutlineFile } from "../storage/outline.js";
import { tableStructure, tempDb } from "../test-support/index.js";
import { MIGRATIONS } from "./index.js";

let db: Db;
const temp = tempDb("ai-editor-db-m002-");

const ENTITIES_V1_DDL = `
CREATE TABLE entities (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook')),
  name        TEXT NOT NULL,
  data        TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE TABLE relation_records (
  id            TEXT PRIMARY KEY,
  source_type   TEXT NOT NULL,
  source_id     TEXT NOT NULL,
  target_type   TEXT NOT NULL,
  target_id     TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  metadata      TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
`;

function createV1Db(): Db {
  const d = temp.track(new Database(join(temp.dir, "data.db")));
  d.exec(ENTITIES_V1_DDL);
  d.exec(
    `INSERT INTO entities (id, type, name, data, created_at, updated_at, deleted_at) VALUES
     ('char-1', 'character', '张三', '{"role":"主角"}', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z', NULL),
     ('hook-1', 'hook', '身世之谜', '{}', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z', '2026-08-02T00:00:00Z'),
     ('set-1', 'setting', '修仙界', '{}', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z', NULL)`,
  );
  d.exec(
    `INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at) VALUES
     ('rel-1', 'character', 'char-1', 'outline_node', 'sc-1', 'appears_in', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z')`,
  );
  setUserVersion(d, 1);
  return d;
}

describe("002_event_timeline 迁移（v1 → v2 → v3 全链路，G2）", () => {
  it("v1 库升级：数据保留（行数/列值）、CHECK 含 event 与 timepoint、sort_order 列存在且旧行为 NULL", () => {
    db = createV1Db();

    runMigrations(db, { migrations: MIGRATIONS });
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

    const entities = db
      .prepare("SELECT id, type, name, data, created_at, updated_at, deleted_at FROM entities ORDER BY id")
      .all() as Array<Record<string, unknown>>;
    expect(entities).toHaveLength(3);
    expect(entities[0]).toMatchObject({ id: "char-1", type: "character", name: "张三", data: '{"role":"主角"}' });
    expect(entities[1]).toMatchObject({ id: "hook-1", type: "hook", name: "身世之谜", deleted_at: "2026-08-02T00:00:00Z" });
    expect(
      (db.prepare("SELECT COUNT(*) AS c FROM relation_records").get() as { c: number }).c,
    ).toBe(1);

    expect(tableStructure(db, "entities").columns.find((c) => c.name === "sort_order")?.notNull).toBe(false);
    const nullOrders = db
      .prepare("SELECT COUNT(*) AS c FROM entities WHERE sort_order IS NULL")
      .get() as { c: number };
    expect(nullOrders.c).toBe(3);

    expect(() =>
      db
        .prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, 'event', ?, ?, ?)")
        .run("ev-1", "藏经阁发现玉佩", "2026-08-03T00:00:00Z", "2026-08-03T00:00:00Z"),
    ).not.toThrow();
    expect(() =>
      db
        .prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, 'timepoint', ?, ?, ?)")
        .run("tp-1", "第二天黄昏", "2026-08-03T00:00:00Z", "2026-08-03T00:00:00Z"),
    ).not.toThrow();
  });

  it("v1 库经 ensureSchemaCompatible 完整链路迁移（含 outline.json 不动）", () => {
    db = createV1Db();
    const outline = { id: "root" as const, type: "root" as const, schema_version: 1, children: [] };
    writeOutlineFile(temp.dir, outline);

    const { db: active, result } = ensureSchemaCompatible(db, join(temp.dir), join(temp.dir, "data.db"));
    db = active;
    expect(result.rebuilt).toBe(false);
    expect(result.migrated).toBe(true);
    expect(result.fromVersion).toBe(1);
    expect(result.toVersion).toBe(SCHEMA_VERSION);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    expect(
      (active.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c,
    ).toBe(3);
    closeDatabase(active);
  });
});
