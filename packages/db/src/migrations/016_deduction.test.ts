// 迁移 016 测试（v15 → v16：剧情推演三表，2026-11）
// 覆盖：重跑幂等（版本已对齐无 pending；手工回退版本重跑不报错且三表结构不变）。
// 存量数据不搬移与两条建库路径的三表结构对等 / 列序 / 无索引契约见 index.test.ts 的全局用例。
import { beforeEach, describe, expect, it } from "vitest";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { tableStructure, tempDb } from "../test-support/index.js";

const T1 = "2026-11-01T10:00:00Z";

/** 016 建出的三张推演表 */
const DEDUCTION_TABLES = ["deduction_sessions", "deduction_rounds", "deduction_drafts"] as const;

let db: Db;
const temp = tempDb("ai-editor-db-migration-016-");

/** 造 v15 库：当前 DDL 库回退掉 016 新增的三表 + 一条存量实体（验证纯 DDL 不搬移） */
function createV15Db(path: string): Db {
  const d = temp.track(openDatabase(path));
  d.exec(`
    DROP TABLE IF EXISTS deduction_drafts;
    DROP TABLE IF EXISTS deduction_rounds;
    DROP TABLE IF EXISTS deduction_sessions;
  `);
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1",
    "character",
    "旧角色",
    T1,
    T1,
  );
  setUserVersion(d, 15);
  return d;
}

beforeEach(() => {
  db = temp.open(); // 空库路径：CREATE_TABLES_SQL 建出全部表（user_version = 0）
});

describe("迁移 016（v15 → v16：剧情推演三表）", () => {
  it("重跑幂等：版本已对齐无 pending；手工回退版本重跑不报错且结构不变", () => {
    const migratedPath = join(temp.dir, "rerun.db");
    try {
      closeDatabase(db); // 释放 beforeEach 打开的 data.db（Windows 目录锁）
      db = createV15Db(migratedPath);
      runMigrations(db, { dbPath: migratedPath });
      const before = DEDUCTION_TABLES.map((table) => tableStructure(db, table));

      expect(runMigrations(db, { dbPath: migratedPath }).applied).toEqual([]);
      setUserVersion(db, 15);
      expect(() => runMigrations(db, { dbPath: migratedPath })).not.toThrow();
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
      expect(DEDUCTION_TABLES.map((table) => tableStructure(db, table))).toEqual(before);
    } finally {
      if (db.open) closeDatabase(db);
    }
  });
});
