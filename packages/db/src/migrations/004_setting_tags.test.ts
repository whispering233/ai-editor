import { beforeEach, describe, expect, it } from "vitest";

import type { Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import {
  DELTA_RECORDS_V3_DDL,
  ENTITIES_V3_DDL,
  RELATION_RECORDS_V1_DDL,
  entityDataOf,
  legacyDbAt,
  tempDb,
} from "../test-support/index.js";
import { MIGRATIONS } from "./index.js";

let db: Db;
const temp = tempDb("ai-editor-mig-004-");

const T0 = "2026-08-01T00:00:00Z";

interface SettingSeed {
  id: string;
  data: string;
}

function createV3Db(settings: SettingSeed[]): Db {
  return legacyDbAt(temp, {
    version: 3,
    bare: ENTITIES_V3_DDL + RELATION_RECORDS_V1_DDL + DELTA_RECORDS_V3_DDL,
    seed: (d) => {
      const insert = d.prepare(
        "INSERT INTO entities (id, type, name, data, created_at, updated_at) VALUES (?, 'setting', ?, ?, ?, ?)",
      );
      for (const s of settings) {
        insert.run(s.id, s.id, s.data, T0, T0);
      }
    },
  });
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
    runMigrations(db, { migrations: MIGRATIONS });
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(entityDataOf(db, "set-a")).toEqual({
      description: "修真界",
      tags: ["势力", "宗门"],
    });
    expect(entityDataOf(db, "set-a")?.rules).toBeUndefined();
    const row = db.prepare("SELECT updated_at FROM entities WHERE id = ?").get("set-a") as { updated_at: string };
    expect(row.updated_at).not.toBe(T0);
  });

  it("空/缺失/非法 rules 原样保留（无 tags 注入），坏 JSON 跳过", () => {
    runMigrations(db, { migrations: MIGRATIONS });
    expect(entityDataOf(db, "set-c")).toEqual({ description: "无标签设定" });
    expect(entityDataOf(db, "set-d")).toEqual({ description: "空数组", rules: [] });
    expect(entityDataOf(db, "set-e")).toBeNull();
    expect(entityDataOf(db, "set-f")).toEqual({ description: "非字符串数组", rules: [42] });
  });

  it("幂等：user_version 已到 5 不再执行（无 tags 不重复注入）", () => {
    runMigrations(db, { migrations: MIGRATIONS });
    const setA = JSON.stringify(entityDataOf(db, "set-a"));
    setUserVersion(db, 3);
    runMigrations(db, { migrations: MIGRATIONS });
    expect(JSON.stringify(entityDataOf(db, "set-a"))).toBe(setA);
  });
});
