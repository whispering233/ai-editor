// T2.1 建表与 schema 版本管理测试
// 临时目录建库，断言表结构 / 索引 / CHECK 约束 / user_version 读写往返
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";

import { openDatabase, closeDatabase, type Db } from "./connection.js";
import { createTables, getUserVersion, SCHEMA_VERSION, setUserVersion } from "./schema.js";
import {
  CREATE_TABLES_SQL,
  annotationRecords,
  deductionDrafts,
  deductionRounds,
  deductionSessions,
  deltaRecords,
  documentRecords,
  documentSnapshots,
  entities,
  practiceFreePieces,
  practiceSamples,
  practiceStylePacks,
  relationRecords,
  writingStatsDaily,
} from "./tables.js";

let dir: string;
let dbPath: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-db-schema-"));
  dbPath = join(dir, "data.db");
  db = openDatabase(dbPath);
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

/** 查 sqlite_master 中的业务表名集合 */
function listTables(d: Db): string[] {
  const rows = d
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

/** 查 PRAGMA index_list 中由 CREATE INDEX 语句创建的索引（排除 PRIMARY KEY 的 sqlite_autoindex_*） */
function listIndexes(d: Db, table: string): Array<{ name: string; partial: number; origin: string }> {
  const rows = d.pragma(`index_list(${table})`) as Array<{ name: string; partial: number; origin: string }>;
  return rows.filter((i) => i.origin === "c");
}

/** 断言某操作抛出指定错误码的 SQLite 约束错误（better-sqlite3 错误码在 error.code，不在 message） */
function expectConstraintError(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable(`应抛出 ${code} 错误`);
  } catch (err) {
    expect((err as { code?: string }).code).toBe(code);
  }
}

describe("tables.ts 双份声明对齐", () => {
 // drizzle 侧声明（键 = 表名）
  const drizzleTables: Record<string, SQLiteTable> = {
    entities,
    relation_records: relationRecords,
    delta_records: deltaRecords,
    document_records: documentRecords,
    practice_samples: practiceSamples,
    practice_free_pieces: practiceFreePieces,
    practice_style_packs: practiceStylePacks,
    writing_stats_daily: writingStatsDaily,
    document_snapshots: documentSnapshots,
    deduction_sessions: deductionSessions,
    deduction_rounds: deductionRounds,
    deduction_drafts: deductionDrafts,
    annotation_records: annotationRecords,
  };

  it("DDL 常量与 sqliteTable 定义列级对齐（列名/类型/notNull/主键）", () => {
    const ddl = parseDdlColumns(CREATE_TABLES_SQL);
 // 表集合双向一致
    expect([...ddl.keys()].sort()).toEqual(Object.keys(drizzleTables).sort());
    for (const [tableName, table] of Object.entries(drizzleTables)) {
      const ddlCols = ddl.get(tableName);
      expect(ddlCols, `${tableName} 应在 DDL 中存在`).toBeDefined();
      const drizzleCols = new Map(
        getTableConfig(table).columns.map((c) => [
          c.name,
          { type: c.getSQLType().toLowerCase(), notNull: c.notNull, primaryKey: c.primary },
        ]),
      );
 // 列名集合一致（防漏列/多列）
      expect([...drizzleCols.keys()].sort(), `${tableName} 列名集合`).toEqual([...ddlCols!.keys()].sort());
 // 每列 type/notNull/primary 一致（防类型或约束漂移）
      for (const [colName, actual] of drizzleCols) {
        expect(actual, `${tableName}.${colName} 声明不一致`).toEqual(ddlCols!.get(colName));
      }
    }
  });

  it("DDL 常量引用的表均已在 drizzle 侧声明（防 DDL 新增表漏声明）", () => {
    const ddl = parseDdlColumns(CREATE_TABLES_SQL);
    for (const tableName of ddl.keys()) {
      expect(drizzleTables[tableName], `${tableName} 未在 tables.ts 声明`).toBeDefined();
    }
  });
});

/**
 * 从 DDL 常量解析每张表的列声明（顶层两空格缩进行）：
 * ` <列名> <类型> <其余约束...>`，列名可能带双引号（"order" 关键字列）。
 * 返回 表名 → 列名 → { type: 'text'|'integer', notNull, primaryKey }。
 * 注释行（开头）、空行与表级约束行（`PRIMARY KEY (...)`——复合主键由行为测试锁定）忽略。
 */
function parseDdlColumns(
  ddl: string,
): Map<string, Map<string, { type: "text" | "integer"; notNull: boolean; primaryKey: boolean }>> {
  const result = new Map<string, Map<string, { type: "text" | "integer"; notNull: boolean; primaryKey: boolean }>>();
  for (const m of ddl.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\);/g)) {
    const cols = new Map<string, { type: "text" | "integer"; notNull: boolean; primaryKey: boolean }>();
    for (const line of m[2].split("\n")) {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith("--")) continue;
      if (/^(PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY|CONSTRAINT)\b/i.test(trimmed)) continue; // 表级约束非列声明
      const colMatch = line.match(/^\s{2}(?:"([^"]+)"|(\w+))\s+(\w+)(.*)$/);
      if (!colMatch) continue;
      const colName = colMatch[1] ?? colMatch[2];
      const rawType = colMatch[3].toLowerCase();
      const rest = colMatch[4];
      cols.set(colName, {
 // 本项目 DDL 仅 TEXT/INTEGER 两种（每列 getSQLType 输出同为 text/integer）
        type: rawType === "text" ? "text" : "integer",
 // SQLite 中（INTEGER PRIMARY KEY rowid 别名除外）主键隐式 NOT NULL——
 // DDL 文本不显式写 NOT NULL 时语义仍为 NOT NULL，与 drizzle .primaryKey 对齐
        notNull: /NOT NULL/.test(rest) || /PRIMARY KEY/.test(rest),
        primaryKey: /PRIMARY KEY/.test(rest),
      });
    }
    result.set(m[1], cols);
  }
  return result;
}

describe("schema.ts 建表", () => {
  it("打开后自动创建 13 张业务表（对话历史已出库为 sessions/*.jsonl；练习三表 2026-10；码字日统计 / 章正文历史快照 / 剧情推演三表 2026-11；段落批注 2026-12）", () => {
    expect(listTables(db).sort()).toEqual(
      [
        "deduction_drafts",
        "deduction_rounds",
        "deduction_sessions",
        "delta_records",
        "document_records",
        "document_snapshots",
        "entities",
        "practice_free_pieces",
        "practice_samples",
        "practice_style_packs",
        "relation_records",
        "writing_stats_daily",
        "annotation_records",
      ].sort(),
    );
  });

  it("relation_records 有 3 个部分索引（WHERE deleted_at IS NULL）", () => {
    const indexes = listIndexes(db, "relation_records");
    const names = indexes.map((i) => i.name).sort();
    expect(names).toEqual(["idx_relation_source", "idx_relation_target", "idx_relation_type"].sort());
 // 全部为部分索引（partial=1）
    for (const idx of indexes) {
      expect(idx.partial).toBe(1);
    }
  });

  it("剧情推演三表无索引（无外键、无索引口径同 practice：单推演几十轮、列表全扫）", () => {
    for (const table of ["deduction_sessions", "deduction_rounds", "deduction_drafts"]) {
      expect(listIndexes(db, table), table).toEqual([]);
    }
  });

  it("createTables 幂等：重复执行不报错、不重复建表", () => {
    expect(() => createTables(db)).not.toThrow();
    expect(listTables(db)).toHaveLength(13);
  });

  it("entities.type CHECK 约束生效：非法 type 插入报错，合法 type 可插入（含 event、timepoint G2）", () => {
    const insert = db.prepare(
      "INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    );
 // 非法 type：SQLITE_CONSTRAINT_CHECK
    expectConstraintError(
      () => insert.run("char-1", "invalid", "测试", "2026-08-01T10:00:00Z", "2026-08-01T10:00:00Z"),
      "SQLITE_CONSTRAINT_CHECK",
    );
 // 合法 type：六类均可插入
    for (const type of ["character", "setting", "location", "hook", "event", "timepoint"]) {
      expect(() => insert.run(`e-${type}`, type, "测试", "2026-08-01T10:00:00Z", "2026-08-01T10:00:00Z")).not.toThrow();
    }
  });

  it("user_version 读写往返（SCHEMA_VERSION = 18，v1→v18 走增量迁移 002→…→018）", () => {
 // 新库默认 0
    expect(getUserVersion(db)).toBe(0);
    setUserVersion(db, SCHEMA_VERSION);
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(18);
  });

  it("entities 有 sort_order 列（时间轴事件全局线性序，仅 event 使用，其余类型 NULL）", () => {
    const cols = db.prepare("PRAGMA table_info(entities)").all() as Array<{ name: string; dflt_value: string | null }>;
    expect(cols.some((c) => c.name === "sort_order")).toBe(true);
 // 非 event 类型插入后 sort_order 为 NULL（未显式指定走默认）
    db.prepare(
      "INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    ).run("char-1", "character", "张三", "2026-08-01T10:00:00Z", "2026-08-01T10:00:00Z");
    const raw = db.prepare("SELECT sort_order FROM entities WHERE id = ?").get("char-1") as { sort_order: number | null };
    expect(raw.sort_order).toBeNull();
  });

  it("setUserVersion 拒绝非整数版本号（防模板拼接注入面）", () => {
 // 非整数：1.5 / NaN / 字符串数字均拒绝
    expect(() => setUserVersion(db, 1.5)).toThrow(/必须是整数/);
    expect(() => setUserVersion(db, Number.NaN)).toThrow(/必须是整数/);
 // 整数正常写入
    expect(() => setUserVersion(db, 2)).not.toThrow();
    expect(getUserVersion(db)).toBe(2);
  });
});
