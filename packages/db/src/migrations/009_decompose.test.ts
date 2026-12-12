import { describe, expect, it } from "vitest";

import type { Db } from "../connection.js";
import { getUserVersion, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { columnNames, tableNames, tempDb } from "../test-support/index.js";
import migration009 from "./009_decompose.js";
import migration010 from "./010_decompose_concurrency.js";

const DECOMPOSE_STEPS = [migration009, migration010];

const T1 = "2026-09-01T10:00:00Z";

let db: Db;
const temp = tempDb("ai-editor-db-m009-");

function createV8Db(): Db {
  const d = temp.open();
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1", "character", "旧角色", T1, T1,
  );
  setUserVersion(d, 8);
  return d;
}

function insertJob(d: Db, id: string): void {
  d.prepare(
    `INSERT INTO decompose_jobs (id, status, scope_start, scope_end, batch_target_chars, model, merge_written, error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, "running", 1, 3, 6000, "faux/model", null, null, T1, T1);
}

describe("009_decompose 迁移（v8 → v9，拆解两表）", () => {
  it("v8 库升级：两表建出（列齐）且可写可读、既有表数据完好、版本推进到 v10（010 顺带）", () => {
    db = createV8Db();
    expect(tableNames(db)).not.toContain("decompose_jobs");

    const { applied } = runMigrations(db, { migrations: DECOMPOSE_STEPS, dbPath: temp.dbPath });
    expect(applied.map((m) => m.version)).toEqual([9, 10]);
    expect(getUserVersion(db)).toBe(10);

    expect(columnNames(db, "decompose_jobs")).toEqual([
      "id",
      "status",
      "scope_start",
      "scope_end",
      "batch_target_chars",
      "model",
      "merge_written",
      "error",
      "created_at",
      "updated_at",
      "concurrency",
    ]);
    expect(columnNames(db, "decompose_batches")).toEqual([
      "job_id",
      "seq",
      "chapter_ids",
      "status",
      "result",
      "attempts",
      "error",
      "updated_at",
    ]);

    insertJob(db, "job-migrated");
    db.prepare(
      "INSERT INTO decompose_batches (job_id, seq, chapter_ids, status, updated_at) VALUES (?, ?, ?, ?, ?)",
    ).run("job-migrated", 1, '["ch-1","ch-2"]', "pending", T1);
    const batch = db
      .prepare("SELECT chapter_ids, attempts, result, error FROM decompose_batches WHERE job_id = ? AND seq = ?")
      .get("job-migrated", 1) as Record<string, unknown>;
    expect(batch).toEqual({ chapter_ids: '["ch-1","ch-2"]', attempts: 0, result: null, error: null });

    const entities = db.prepare("SELECT id, name FROM entities").all() as Array<{ id: string; name: string }>;
    expect(entities).toEqual([{ id: "char-1", name: "旧角色" }]);
  });

  it("迁移幂等：版本已对齐 → 无 pending；手工回退版本重跑 → CREATE IF NOT EXISTS 不报错、旧行不丢", () => {
    db = createV8Db();
    runMigrations(db, { migrations: DECOMPOSE_STEPS, dbPath: temp.dbPath });
    insertJob(db, "job-keep");

    const again = runMigrations(db, { migrations: DECOMPOSE_STEPS, dbPath: temp.dbPath });
    expect(again.applied).toEqual([]);
    expect(again.snapshot).toBeNull();

    setUserVersion(db, 8);
    expect(() => runMigrations(db, { migrations: DECOMPOSE_STEPS, dbPath: temp.dbPath })).not.toThrow();
    expect(getUserVersion(db)).toBe(10);
    expect((db.prepare("SELECT COUNT(*) AS c FROM decompose_jobs").get() as { c: number }).c).toBe(1);
  });
});
