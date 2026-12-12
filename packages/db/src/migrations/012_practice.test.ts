import { describe, expect, it } from "vitest";

import type { Db } from "../connection.js";
import { getUserVersion, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { columnNames, tableStructure, tempDb } from "../test-support/index.js";
import migration012 from "./012_practice.js";

const LEGACY_TABLES = ["practice_targets", "practice_samples"] as const;

let db: Db;
const temp = tempDb("ai-editor-db-migration-012-");

function countSampleRows(d: Db): number {
  return (d.prepare("SELECT COUNT(*) AS c FROM practice_samples").get() as { c: number }).c;
}

function dropPracticeTables(d: Db): void {
  d.exec("DROP TABLE IF EXISTS practice_samples");
  d.exec("DROP TABLE IF EXISTS practice_free_pieces");
  d.exec("DROP TABLE IF EXISTS practice_style_packs");
}

function createV11Db(): Db {
  const d = temp.open();
  dropPracticeTables(d);
  setUserVersion(d, 11);
  return d;
}

describe("迁移 012（v11 → v12：练习两表）", () => {
  it("v11 库跑 012：两表按旧形状建出且可写可读、版本推进到 12；SCHEMA_VERSION 已越到 14", () => {
    db = createV11Db();
    for (const table of LEGACY_TABLES) {
      expect(columnNames(db, table), `${table} 迁移前应不存在`).toEqual([]);
    }

    const { applied } = runMigrations(db, { migrations: [migration012], dbPath: temp.dbPath });
    expect(applied.map((m) => m.version)).toEqual([12]);
    expect(getUserVersion(db)).toBe(12);

    expect(columnNames(db, "practice_targets")).toEqual(["id", "name", "observation", "created_at", "updated_at"]);
    expect(columnNames(db, "practice_samples")).toEqual([
      "id",
      "target_id",
      "source_kind",
      "source_label",
      "text",
      "draft",
      "feedback",
      "created_at",
      "updated_at",
    ]);
    expect(tableStructure(db, "practice_samples").indexes).toEqual([]);

    db.prepare(
      "INSERT INTO practice_targets (id, name, observation, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    ).run("pt-legacy", "汪曾祺", null, "2026-10-01T00:00:00Z", "2026-10-01T00:00:00Z");
    db.prepare(
      `INSERT INTO practice_samples (id, target_id, source_kind, source_label, text, draft, feedback, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      "ps-legacy",
      "pt-legacy",
      "paste",
      "受戒节选",
      "明海出家已经四年了。",
      "",
      null,
      "2026-10-01T00:00:00Z",
      "2026-10-01T00:00:00Z",
    );
    expect(countSampleRows(db)).toBe(1);

    expect(runMigrations(db, { migrations: [migration012], dbPath: temp.dbPath }).applied).toEqual([]);
    setUserVersion(db, 11);
    expect(() => runMigrations(db, { migrations: [migration012], dbPath: temp.dbPath })).not.toThrow();
    expect(getUserVersion(db)).toBe(12);
    expect(countSampleRows(db)).toBe(1);
  });
});