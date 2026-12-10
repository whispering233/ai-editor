// 迁移 017 测试（v16 → v17：段落批注表，2026-12）
// 覆盖：空库路径（CREATE_TABLES_SQL）与迁移路径建出的结构逐项一致 / v16 存量数据完好 / 重跑幂等。
// 列序（kind 恒为末列）/ 默认值 / 无索引契约见 index.test.ts 的全局用例。
import { beforeEach, describe, expect, it } from "vitest";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { entityCount, tableStructure, tempDb } from "../test-support/index.js";

const T1 = "2026-12-01T10:00:00Z";

let db: Db;
const temp = tempDb("ai-editor-db-migration-017-");

/** 造 v16 库：当前 DDL 库回退掉 017 新增的表 + 一条存量实体（验证纯 DDL 不搬移） */
function createV16Db(path: string): Db {
  const d = temp.track(openDatabase(path));
  d.exec("DROP TABLE IF EXISTS annotation_records;");
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1",
    "character",
    "旧角色",
    T1,
    T1,
  );
  setUserVersion(d, 16);
  return d;
}

beforeEach(() => {
  db = temp.open(); // 空库路径：CREATE_TABLES_SQL 建出全部表（user_version = 0）
});

describe("迁移 017（v16 → v17：段落批注表）", () => {
 // 018 的头注释把「fresh 与 migrated 列序逐项相等」指向本断言 ⇒ 保留最小形态（细则在 index.test.ts）
  it("空库路径与迁移路径建出的 annotation_records 结构逐项一致", () => {
    const fresh = temp.track(openDatabase(join(temp.dir, "fresh.db")));
    const migratedPath = join(temp.dir, "migrated.db");
    closeDatabase(db); // 本测试改用迁移路径的库（db 变量改指它，afterEach 关它）
    db = createV16Db(migratedPath);
    try {
      expect(tableStructure(db, "annotation_records").columns).toEqual([]); // 前置：v16 无该表

      const { applied } = runMigrations(db, { dbPath: migratedPath });
      expect(applied.map((m) => m.version)).toEqual([17, 18]); // 017 建表 + 018 加 kind（同一次 run 顺带补齐）
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

      expect(tableStructure(db, "annotation_records")).toEqual(tableStructure(fresh, "annotation_records"));
      expect(entityCount(db)).toBe(1); // 纯 DDL：存量数据不动
    } finally {
      closeDatabase(fresh);
    }
  });

  it("重跑幂等：版本已对齐无 pending；手工回退版本重跑不报错且结构不变", () => {
    const migratedPath = join(temp.dir, "rerun.db");
    try {
      closeDatabase(db); // 释放 beforeEach 打开的 data.db（Windows 目录锁）
      db = createV16Db(migratedPath);
      runMigrations(db, { dbPath: migratedPath });
      const before = tableStructure(db, "annotation_records");

      expect(runMigrations(db, { dbPath: migratedPath }).applied).toEqual([]);
      setUserVersion(db, 16);
      expect(() => runMigrations(db, { dbPath: migratedPath })).not.toThrow();
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
      expect(tableStructure(db, "annotation_records")).toEqual(before);
    } finally {
      if (db.open) closeDatabase(db);
    }
  });
});
