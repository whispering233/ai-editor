// 迁移 017 测试（v16 → v17：段落批注表，2026-12）
// 覆盖：空库路径（CREATE_TABLES_SQL）与迁移路径建出的结构逐项一致（PRAGMA table_info + index_list）、
// 列序 / 默认值 / 无索引契约、v16 存量数据完好、重跑幂等。
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";

const T1 = "2026-12-01T10:00:00Z";

/** 列名与列序（DDL / CREATE_TABLES_SQL 逐字同形） */
const ANNOTATION_COLUMNS = [
  "id",
  "chapter_id",
  "quote",
  "body",
  "author",
  "status",
  "created_at",
  "updated_at",
  "kind",
] as const;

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
  const columns = (
    d.pragma(`table_info(${table})`) as Array<{
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
      pk: number;
    }>
  ).map((c) => ({
    name: c.name,
    type: c.type,
    notNull: c.notnull === 1,
    defaultValue: c.dflt_value,
    primaryKeyPosition: c.pk,
  }));
  const indexes = (
    d.pragma(`index_list(${table})`) as Array<{
      name: string;
      unique: number;
      origin: string;
      partial: number;
    }>
  )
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

/** 造 v16 库：当前 DDL 库回退掉 017 新增的表 + 一条存量实体（验证纯 DDL 不搬移） */
function createV16Db(path: string): Db {
  const d = openDatabase(path);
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

function entityCount(d: Db): number {
  return (d.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-db-migration-017-"));
  dbPath = join(dir, "data.db");
  db = openDatabase(dbPath); // 空库路径：CREATE_TABLES_SQL 建出全部表（user_version = 0）
});

afterEach(() => {
  if (db.open) closeDatabase(db);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("迁移 017（v16 → v17：段落批注表）", () => {
  it("空库路径与迁移路径建出的结构逐项一致（列序 + 默认值 + 无索引）", () => {
    const fresh = openDatabase(join(dir, "fresh.db"));
    const migratedPath = join(dir, "migrated.db");
    closeDatabase(db); // 本测试改用迁移路径的库（db 变量改指它，afterEach 关它）
    db = createV16Db(migratedPath);
    try {
      expect(tableStructure(db, "annotation_records").columns).toEqual([]); // 前置：v16 无该表
      expect(entityCount(db)).toBe(1);

      const { applied } = runMigrations(db, { dbPath: migratedPath });
      expect(applied.map((m) => m.version)).toEqual([17, 18]); // 017 建表 + 018 加 kind（同一次 run 顺带补齐）
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

      const migrated = tableStructure(db, "annotation_records");
      expect(migrated).toEqual(tableStructure(fresh, "annotation_records"));
      expect(migrated.columns.map((c) => c.name)).toEqual([...ANNOTATION_COLUMNS]);
      expect(migrated.indexes).toEqual([]); // 无外键、无索引（同 practice / deduction 先例）
      expect(migrated.columns.find((c) => c.name === "status")?.defaultValue).toBe("'open'");
      expect(migrated.columns.find((c) => c.name === "kind")?.defaultValue).toBe("'general'");
      expect(entityCount(db)).toBe(1); // 纯 DDL：存量数据不动
    } finally {
      closeDatabase(fresh);
    }
  });

  it("重跑幂等：版本已对齐无 pending；手工回退版本重跑不报错且结构不变", () => {
    const migratedPath = join(dir, "rerun.db");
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
