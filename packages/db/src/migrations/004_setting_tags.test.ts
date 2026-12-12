import { beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { join } from "node:path";

import type { Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { tempDb } from "../test-support/index.js";
import { MIGRATIONS } from "./index.js";

let db: Db;
const temp = tempDb("ai-editor-mig-004-");

const ENTITIES_V3_DDL = `
CREATE TABLE entities (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook', 'event', 'timepoint')),
  name        TEXT NOT NULL,
  data        TEXT NOT NULL DEFAULT '{}',
  sort_order  INTEGER,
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
CREATE TABLE delta_records (
  id          TEXT PRIMARY KEY,
  node_id     TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  changes     TEXT NOT NULL,
  description TEXT NOT NULL,
  "order"     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
`;

const T0 = "2026-08-01T00:00:00Z";

interface SettingSeed {
  id: string;
  data: string;
}

function createV3Db(settings: SettingSeed[]): Db {
  const d = temp.track(new Database(join(temp.dir, "data.db")));
  d.exec(ENTITIES_V3_DDL);
  const insert = d.prepare(
    "INSERT INTO entities (id, type, name, data, created_at, updated_at) VALUES (?, 'setting', ?, ?, ?, ?)",
  );
  for (const s of settings) {
    insert.run(s.id, s.id, s.data, T0, T0);
  }
  setUserVersion(d, 3);
  return d as unknown as Db;
}

function settingData(id: string): Record<string, unknown> | null {
  const row = db.prepare("SELECT data FROM entities WHERE id = ?").get(id) as { data: string };
  try {
    return JSON.parse(row.data) as Record<string, unknown>;
  } catch {
    return null;
  }
}

describe("迁移 004（setting 旧 rules → data.tags，K2 修订）", () => {
  beforeEach(() => {
    db = createV3Db([
      { id: "set-a", data: JSON.stringify({ description: "修真界", rules: ["势力", "宗门"] }) },
      { id: "set-b", data: JSON.stringify({ description: "藏剑阁", rules: ["势力"] }) },
      { id: "set-c", data: JSON.stringify({ description: "无标签设定" }) },
      { id: "set-d", data: JSON.stringify({ description: "空数组", rules: [] }) },
      { id: "set-e", data: "not-json" },
      { id: "set-f", data: JSON.stringify({ description: "非字符串数组", rules: [42] }) },
    ]);
  });

  it("旧 rules 分类值 → data.tags（复制 + 移除 rules）+ updated_at 刷新 + user_version = 5", () => {
    runMigrations(db, MIGRATIONS);
    expect(getUserVersion(db as unknown as Database.Database)).toBe(SCHEMA_VERSION);
    expect(settingData("set-a")).toEqual({
      description: "修真界",
      tags: ["势力", "宗门"],
    });
    expect(settingData("set-a").rules).toBeUndefined();
    const row = db.prepare("SELECT updated_at FROM entities WHERE id = ?").get("set-a") as { updated_at: string };
    expect(row.updated_at).not.toBe(T0);
  });

  it("空/缺失/非法 rules 原样保留（无 tags 注入），坏 JSON 跳过", () => {
    runMigrations(db, MIGRATIONS);
    expect(settingData("set-c")).toEqual({ description: "无标签设定" });
    expect(settingData("set-d")).toEqual({ description: "空数组", rules: [] });
    expect(settingData("set-e")).toBeNull();
    expect(settingData("set-f")).toEqual({ description: "非字符串数组", rules: [42] });
  });

  it("幂等：user_version 已到 5 不再执行（无 tags 不重复注入）", () => {
    runMigrations(db, MIGRATIONS);
    const setA = JSON.stringify(settingData("set-a"));
    setUserVersion(db as unknown as Database.Database, 3);
    runMigrations(db, MIGRATIONS);
    expect(JSON.stringify(settingData("set-a"))).toBe(setA);
  });
});
