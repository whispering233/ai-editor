// 迁移 016 测试（v15 → v16：剧情推演三表，2026-11）
// 覆盖：空库路径（CREATE_TABLES_SQL）与迁移路径建出的三表结构逐项一致（PRAGMA table_info +
// index_list）、列序与「无索引」契约、v15 存量数据完好、重跑幂等。
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";

const T1 = "2026-11-01T10:00:00Z";

/** 三表的列名与列序（DDL / CREATE_TABLES_SQL 逐字同形） */
const DEDUCTION_COLUMNS = {
  deduction_sessions: ["id", "name", "anchor", "created_at", "updated_at"],
  deduction_rounds: [
    "id",
    "session_id",
    "parent_candidate_id",
    "params",
    "candidates",
    "selected_candidate_id",
    "created_at",
  ],
  deduction_drafts: ["id", "name", "anchor", "chapters", "promoted_at", "created_at", "updated_at"],
} as const;

/** 表结构快照（独立比对用，不经 drizzle 声明层） */
interface TableStructure {
  columns: Array<{
    name: string;
    type: string;
    notNull: boolean;
    defaultValue: string | null;
    primaryKeyPosition: number;
  }>;
  indexes: Array<{ name: string; unique: boolean; partial: boolean; columns: string[] }>;
}

let dir: string;
let dbPath: string;
let db: Db;

function tableStructure(d: Db, table: string): TableStructure {
  const columns = (d.pragma(`table_info(${table})`) as Array<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
    pk: number;
  }>).map((c) => ({
    name: c.name,
    type: c.type,
    notNull: c.notnull === 1,
    defaultValue: c.dflt_value,
    primaryKeyPosition: c.pk,
  }));
  const indexes = (d.pragma(`index_list(${table})`) as Array<{
    name: string;
    unique: number;
    origin: string;
    partial: number;
  }>)
    .filter((i) => i.origin === "c") // 只比对显式 CREATE INDEX；主键 autoindex 不算
    .map((i) => ({
      name: i.name,
      unique: i.unique === 1,
      partial: i.partial === 1,
      columns: (d.pragma(`index_info(${i.name})`) as Array<{ seqno: number; name: string }>)
        .sort((a, b) => a.seqno - b.seqno)
        .map((c) => c.name),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { columns, indexes };
}

/** 造 v15 库：当前 DDL 库回退掉 016 新增的三表 + 一条存量实体（验证纯 DDL 不搬移） */
function createV15Db(path: string): Db {
  const d = openDatabase(path);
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

function entityCount(d: Db): number {
  return (d.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-db-migration-016-"));
  dbPath = join(dir, "data.db");
  db = openDatabase(dbPath); // 空库路径：CREATE_TABLES_SQL 建出全部表（user_version = 0）
});

afterEach(() => {
  if (db.open) closeDatabase(db);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("迁移 016（v15 → v16：剧情推演三表）", () => {
  it("空库路径与迁移路径建出的三表结构逐项一致（列序 + 无索引）", () => {
    const fresh = openDatabase(join(dir, "fresh.db"));
    const migratedPath = join(dir, "migrated.db");
    closeDatabase(db); // 本测试改用迁移路径的库（db 变量改指它，afterEach 关它）
    db = createV15Db(migratedPath);
    try {
      for (const table of Object.keys(DEDUCTION_COLUMNS)) {
        expect(tableStructure(db, table).columns).toEqual([]); // 前置：v15 结构无该表
      }
      expect(entityCount(db)).toBe(1);

      const { applied } = runMigrations(db, { dbPath: migratedPath });
      expect(applied.map((m) => m.version)).toEqual([16, 17, 18]); // 016 建三表 + 017 批注表 + 018 批注 kind 列（同一次 open 顺带补齐）
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

      for (const [table, columns] of Object.entries(DEDUCTION_COLUMNS)) {
        const migrated = tableStructure(db, table);
        expect(migrated).toEqual(tableStructure(fresh, table));
        expect(migrated.columns.map((c) => c.name)).toEqual(columns);
        expect(migrated.indexes).toEqual([]); // 无外键、无索引（同 practice 三表先例）
      }
      expect(entityCount(db)).toBe(1); // 纯 DDL：存量数据不动
    } finally {
      closeDatabase(fresh);
    }
  });

  it("重跑幂等：版本已对齐无 pending；手工回退版本重跑不报错且结构不变", () => {
    const migratedPath = join(dir, "rerun.db");
    try {
      closeDatabase(db); // 释放 beforeEach 打开的 data.db（Windows 目录锁）
      db = createV15Db(migratedPath);
      runMigrations(db, { dbPath: migratedPath });
      const before = Object.fromEntries(
        Object.keys(DEDUCTION_COLUMNS).map((table) => [table, tableStructure(db, table)]),
      );

      expect(runMigrations(db, { dbPath: migratedPath }).applied).toEqual([]);
      setUserVersion(db, 15);
      expect(() => runMigrations(db, { dbPath: migratedPath })).not.toThrow();
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
      for (const table of Object.keys(DEDUCTION_COLUMNS)) {
        expect(tableStructure(db, table)).toEqual(before[table]);
      }
    } finally {
      if (db.open) closeDatabase(db);
    }
  });
});
