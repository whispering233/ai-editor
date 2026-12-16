import { describe, expect, it } from "vitest";

import type { Db } from "../connection.js";
import { getUserVersion, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { columnNames, legacyDbAt, tempDb } from "../test-support/index.js";
import migration009 from "./009_decompose.js";
import migration010 from "./010_decompose_concurrency.js";

const DECOMPOSE_STEPS = [migration009, migration010];

const T1 = "2026-09-01T10:00:00Z";

let db: Db;
const temp = tempDb("ai-editor-db-m010-");

function createV9Db(): Db {
  return legacyDbAt(temp, {
    version: 9,
    seed: (d) => {
      migration009.up(d);
      d.prepare(
        `INSERT INTO decompose_jobs (id, status, scope_start, scope_end, batch_target_chars, model, merge_written, error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run("job-legacy", "done", 1, 2, 12000, "faux/model", null, null, T1, T1);
      d.prepare(
        "INSERT INTO decompose_batches (job_id, seq, chapter_ids, status, updated_at) VALUES (?, ?, ?, ?, ?)",
      ).run("job-legacy", 1, '["ch-1","ch-2"]', "done", T1);
    },
  });
}

describe("010_decompose_concurrency 迁移（v9 → v10，decompose_jobs.concurrency）", () => {
  it("v9 库升级：列建出（列序与声明一致）且存量行回填 1、既有批行数据完好、版本推进到 v10", () => {
    db = createV9Db();
    expect(columnNames(db, "decompose_jobs")).not.toContain("concurrency");

    const { applied } = runMigrations(db, { migrations: DECOMPOSE_STEPS, dbPath: temp.dbPath });
    expect(applied.map((m) => m.version)).toEqual([10]);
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
    expect(db.prepare("SELECT concurrency FROM decompose_jobs WHERE id = ?").get("job-legacy")).toEqual({ concurrency: 1 });
    db.prepare(
      `INSERT INTO decompose_jobs (id, status, scope_start, scope_end, batch_target_chars, concurrency, model, merge_written, error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("job-new", "pending", 1, 2, 12000, 4, null, null, null, T1, T1);
    expect(db.prepare("SELECT concurrency FROM decompose_jobs WHERE id = ?").get("job-new")).toEqual({ concurrency: 4 });
    expect(db.prepare("SELECT chapter_ids, status FROM decompose_batches WHERE job_id = ? AND seq = ?").get("job-legacy", 1)).toEqual({
      chapter_ids: '["ch-1","ch-2"]',
      status: "done",
    });
  });

  it("迁移幂等：版本已对齐 → 无 pending；手工回退版本重跑 → 不撞 duplicate column、旧行不丢", () => {
    db = createV9Db();
    runMigrations(db, { migrations: DECOMPOSE_STEPS, dbPath: temp.dbPath });

    const again = runMigrations(db, { migrations: DECOMPOSE_STEPS, dbPath: temp.dbPath });
    expect(again.applied).toEqual([]);
    expect(again.snapshot).toBeNull();

    setUserVersion(db, 9);
    expect(() => runMigrations(db, { migrations: DECOMPOSE_STEPS, dbPath: temp.dbPath })).not.toThrow();
    expect(getUserVersion(db)).toBe(10);
    expect(columnNames(db, "decompose_jobs").filter((name) => name === "concurrency")).toHaveLength(1);
    expect(db.prepare("SELECT concurrency FROM decompose_jobs WHERE id = ?").get("job-legacy")).toEqual({ concurrency: 1 });
  });
});
