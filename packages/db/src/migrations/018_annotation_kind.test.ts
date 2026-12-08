// 018 迁移测试（annotation_records 新增 kind 列：批注意见类型，纯 DDL + 存量行回填 general）
//
// 覆盖：
// - v17 库跑 018：`kind` 追加为**末列**（ALTER TABLE 只能追加；fresh DDL 必须同序）、
//   存量行回填 `general`、既有表数据完好
// - 空库路径与迁移路径的 annotation_records 结构逐项一致（列名 / 类型 / NOT NULL / 默认值）
// - 重复执行幂等（版本已对齐无 pending；手工回退版本重跑不撞 duplicate column）
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { runMigrations } from "../queries/migration.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";

const T1 = "2026-12-08T10:00:00Z";

/** v17 的 annotation_records 形状（018 之前；kind 尚不存在） */
const V17_COLUMNS = [
  "id",
  "chapter_id",
  "quote",
  "body",
  "author",
  "status",
  "created_at",
  "updated_at",
] as const;

const V17_ANNOTATION_DDL = `
CREATE TABLE annotation_records (
  id         TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL,
  quote      TEXT NOT NULL,
  body       TEXT NOT NULL,
  author     TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);`;

let dir: string;
let dbPath: string;
let db: Db;

/** 造 v17 库：当前 DDL 库把 annotation_records 换回 v17 形状 + 一条旧批注 + 一条实体 */
function createV17Db(path: string): Db {
  const d = openDatabase(path);
  d.exec("DROP TABLE IF EXISTS annotation_records;");
  d.exec(V17_ANNOTATION_DDL);
  d.prepare(
    `INSERT INTO annotation_records (id, chapter_id, quote, body, author, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run("ann-old", "ch-1", "他推开门", "旧意见", "ai", "open", T1, T1);
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1",
    "character",
    "旧角色",
    T1,
    T1,
  );
  setUserVersion(d, 17);
  return d;
}

function columnInfo(d: Db): Array<{ name: string; type: string; notNull: number; defaultValue: string | null }> {
  const rows = d.prepare("PRAGMA table_info(annotation_records)").all() as Array<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
  }>;
  return rows.map((row) => ({
    name: row.name,
    type: row.type,
    notNull: row.notnull,
    defaultValue: row.dflt_value,
  }));
}

function entityCount(d: Db): number {
  return (d.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-db-migration-018-"));
  dbPath = join(dir, "data.db");
  db = openDatabase(dbPath); // 空库路径：CREATE_TABLES_SQL 建出全部表（user_version = 0）
});

afterEach(() => {
  if (db.open) closeDatabase(db);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("迁移 018（v17 → v18：段落批注 kind 列）", () => {
  it("v17 库前向迁移：kind 追加为末列、旧行回填 general、重复执行幂等", () => {
    closeDatabase(db); // 改用 v17 夹具库（同一 dbPath 不能同时开两个连接）
    db = createV17Db(dbPath);
    expect(columnInfo(db).map((c) => c.name)).toEqual([...V17_COLUMNS]); // 前置：v17 无 kind

    const { applied } = runMigrations(db, { dbPath });
    expect(applied.map((m) => m.version)).toEqual([18]);
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(18);

    const columns = columnInfo(db);
    expect(columns.map((c) => c.name)).toEqual([...V17_COLUMNS, "kind"]);
    expect(columns[columns.length - 1]).toMatchObject({
      name: "kind",
      type: "TEXT",
      notNull: 1,
      defaultValue: "'general'",
    });

    const old = db.prepare("SELECT kind FROM annotation_records WHERE id = 'ann-old'").get() as { kind: string };
    expect(old.kind).toBe("general");
    expect(entityCount(db)).toBe(1); // 纯 DDL：既有数据不动

    // 幂等：版本已对齐 → 无 pending；手工回退版本重跑 → hasColumn 守卫，不撞 duplicate column
    expect(runMigrations(db, { dbPath }).applied).toEqual([]);
    setUserVersion(db, 17);
    expect(() => runMigrations(db, { dbPath })).not.toThrow();
    expect(columnInfo(db).filter((c) => c.name === "kind")).toHaveLength(1);
    expect(entityCount(db)).toBe(1);
  });

  it("空库路径与迁移路径的 annotation_records 结构逐项一致", () => {
    const fresh = openDatabase(join(dir, "fresh.db"));
    try {
      closeDatabase(db);
      db = createV17Db(dbPath);
      runMigrations(db, { dbPath });
      expect(columnInfo(db)).toEqual(columnInfo(fresh));
    } finally {
      closeDatabase(fresh);
    }
  });
});
