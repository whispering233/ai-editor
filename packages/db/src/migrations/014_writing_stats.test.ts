// 迁移 014 测试（v13 → v14：新增 writing_stats_daily 码字日统计表，2026-11）
// 覆盖：v13 旧库升级（表已建且可写、既有表数据完好、旧项目表为空）/ 幂等（重跑与手工回退版本重跑）。
// 两条建库路径的表结构对等与全新空库短路见 index.test.ts。
import { beforeEach, describe, expect, it } from "vitest";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { tableStructure, tempDb } from "../test-support/index.js";

const T1 = "2026-11-01T10:00:00Z";

let db: Db;
const temp = tempDb("ai-editor-db-migration-014-");

/** 造 v13 库：当前 DDL 库回退掉 014 新增的表（014 为纯 DDL，结构差异即新表）+ 存量数据 */
function createV13Db(path: string): Db {
  const d = temp.track(openDatabase(path));
  d.exec("DROP TABLE IF EXISTS writing_stats_daily");
  d.exec("DROP TABLE IF EXISTS document_snapshots"); // 015 才建（本用例造的是 v13 库，015 随之一起跑）
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1",
    "character",
    "旧角色",
    T1,
    T1,
  );
  d.prepare(
    "INSERT INTO document_records (owner_kind, owner_id, content, content_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run("chapter", "ch-1", "[]", "", T1, T1);
  setUserVersion(d, 13);
  return d;
}

beforeEach(() => {
  db = temp.open(); // 空库路径：CREATE_TABLES_SQL 建出全部表（user_version = 0）
});

describe("迁移 014（v13 → v14：码字日统计表）", () => {
  it("v13 存量库跑迁移：表已建且可写可读、既有表数据完好、重跑与回退版本重跑均幂等", () => {
    closeDatabase(db);
    db = createV13Db(temp.dbPath);
    expect(getUserVersion(db)).toBe(13);

    runMigrations(db, { dbPath: temp.dbPath });
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
 // 既有表数据完好（纯 DDL 不重建、不搬移）
    expect((db.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM document_records").get() as { c: number }).c).toBe(1);
 // 旧项目没有历史统计：表为空（首次保存正文后才开始累计）
    expect((db.prepare("SELECT COUNT(*) AS c FROM writing_stats_daily").get() as { c: number }).c).toBe(0);

 // 迁移 DDL 建出的表可写可读（直插，不经 helper）
    db.prepare("INSERT INTO writing_stats_daily (stat_date, chars, updated_at) VALUES (?, ?, ?)").run(
      "2026-11-01",
      120,
      T1,
    );
    expect(db.prepare("SELECT chars FROM writing_stats_daily WHERE stat_date = ?").get("2026-11-01")).toEqual({
      chars: 120,
    });

    const afterFirst = tableStructure(db, "writing_stats_daily");
 // 幂等：版本已对齐 → 无 pending（不重放）；手工回退版本重跑 → 不报错且结构/行不变
    expect(runMigrations(db, { dbPath: temp.dbPath }).applied).toEqual([]);
    setUserVersion(db, 13);
    expect(() => runMigrations(db, { dbPath: temp.dbPath })).not.toThrow();
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(tableStructure(db, "writing_stats_daily")).toEqual(afterFirst);
    expect(db.prepare("SELECT chars FROM writing_stats_daily WHERE stat_date = ?").get("2026-11-01")).toEqual({
      chars: 120,
    });
  });
});
