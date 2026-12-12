import { beforeEach, describe, expect, it } from "vitest";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { tableNames, tableStructure, tempDb } from "../test-support/index.js";
import migration012 from "./012_practice.js";

const PRACTICE_TABLES = ["practice_samples", "practice_free_pieces", "practice_style_packs"] as const;

const LEGACY_TABLES = ["practice_targets", "practice_samples"] as const;

const LEGACY_SAMPLE_INDEX = "idx_practice_samples_target";

const T1 = "2026-10-01T00:00:00Z";

function sampleIndexNames(d: Db): string[] {
  return tableStructure(d, "practice_samples").indexes.map((i) => i.name);
}

let db: Db;
const temp = tempDb("ai-editor-db-migration-013-");

function createV12Db(path: string): Db {
  const d = temp.track(openDatabase(path));
  d.exec("DROP TABLE IF EXISTS practice_samples");
  d.exec("DROP TABLE IF EXISTS practice_free_pieces");
  d.exec("DROP TABLE IF EXISTS practice_style_packs");
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1",
    "character",
    "旧角色",
    T1,
    T1,
  );
  setUserVersion(d, 11);
  runMigrations(d, { migrations: [migration012], dbPath: path });
  d.exec("CREATE INDEX IF NOT EXISTS idx_practice_samples_target ON practice_samples (target_id)");
  d.prepare(
    "INSERT INTO practice_targets (id, name, observation, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
  ).run("pt-legacy", "旧目标", null, T1, T1);
  d.prepare(
    `INSERT INTO practice_samples (id, target_id, source_kind, source_label, text, draft, feedback, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run("ps-legacy", "pt-legacy", "paste", "旧样本", "旧范文", "", null, T1, T1);
  return d;
}

beforeEach(() => {
  db = temp.open();
});

describe("迁移 013（v12 → v13：练习模型重建）", () => {
  it("旧两表与旧索引被 DROP、样本表换为新形状（三表结构对等见 index.test.ts）", () => {
    const migratedPath = join(temp.dir, "migrated.db");
    db = createV12Db(migratedPath);
    expect(tableNames(db)).toEqual(expect.arrayContaining([...LEGACY_TABLES]));
    expect(tableStructure(db, "practice_samples").columns.map((c) => c.name)).toContain("target_id");
    expect(sampleIndexNames(db)).toContain(LEGACY_SAMPLE_INDEX);
    for (const table of PRACTICE_TABLES.filter((t) => t !== "practice_samples")) {
      expect(tableStructure(db, table).columns, `${table} 迁移前应不存在`).toEqual([]);
    }

    const { applied } = runMigrations(db, { dbPath: migratedPath });
    expect(applied.map((m) => m.version)).toEqual([13, 14, 15, 16, 17, 18]);
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

    expect(tableNames(db)).not.toContain("practice_targets");
    expect(tableStructure(db, "practice_samples").columns.map((c) => c.name)).not.toContain("target_id");
    expect(sampleIndexNames(db)).not.toContain(LEGACY_SAMPLE_INDEX);
    expect(tableStructure(db, "practice_samples").indexes).toEqual([]);
  });

  it("v12 库跑迁移：旧行随旧表消失、既有表数据完好、三表可写可读；重跑与回退版本重跑均幂等", () => {
    closeDatabase(db);
    const migratedPath = join(temp.dir, "v12.db");
    db = createV12Db(migratedPath);
    expect(getUserVersion(db)).toBe(12);

    runMigrations(db, { dbPath: migratedPath });
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_samples").get() as { c: number }).c).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c).toBe(1);

    db.prepare(
      "INSERT INTO practice_samples (id, work_id, excerpt_label, text, draft, feedback, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("ps-new", "longzu", "节选", "范文", "", null, T1, T1);
    db.prepare(
      `INSERT INTO practice_free_pieces (id, topic, brief, topic_source, draft, feedback, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("pf-new", "", "", "ai", "", null, T1, T1);
    db.prepare("INSERT INTO practice_style_packs (author_id, content, updated_at) VALUES (?, ?, ?)").run(
      "jiangnan",
      "覆盖内容",
      T1,
    );
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_samples").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_free_pieces").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_style_packs").get() as { c: number }).c).toBe(1);

    const afterFirst = PRACTICE_TABLES.map((table) => tableStructure(db, table));

    expect(runMigrations(db, { dbPath: migratedPath }).applied).toEqual([]);
    setUserVersion(db, 12);
    expect(() => runMigrations(db, { dbPath: migratedPath })).not.toThrow();
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(PRACTICE_TABLES.map((table) => tableStructure(db, table))).toEqual(afterFirst);
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_samples").get() as { c: number }).c).toBe(0);
  });
});