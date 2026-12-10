// 卡 2 迁移 013 测试（v12 → v13：作家文风练习模型重建，2026-10）
// 覆盖：v12 旧两表与旧索引被 DROP、旧行随表消失、既有表数据完好、新形状可写可读 /
// 迁移幂等（重跑与手工回退版本重跑均不报错、结构不变）。两条建库路径的三表结构对等见 index.test.ts。
import { beforeEach, describe, expect, it } from "vitest";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { tableNames, tableStructure, tempDb } from "../test-support/index.js";
import migration012 from "./012_practice.js";

/** 013 建出的三张练习表 */
const PRACTICE_TABLES = ["practice_samples", "practice_free_pieces", "practice_style_packs"] as const;

/** v12 的旧两表（013 拆除目标） */
const LEGACY_TABLES = ["practice_targets", "practice_samples"] as const;

/** v12 的旧索引（013 的 `DROP INDEX IF EXISTS` 目标） */
const LEGACY_SAMPLE_INDEX = "idx_practice_samples_target";

const T1 = "2026-10-01T00:00:00Z";

/** 样本表上的非内部索引名（013 前后比对旧索引用；读法单源 = test-support 的 tableStructure） */
function sampleIndexNames(d: Db): string[] {
  return tableStructure(d, "practice_samples").indexes.map((i) => i.name);
}

let db: Db;
const temp = tempDb("ai-editor-db-migration-013-");

/** 回退练习三表（每表一条字面量语句，无拼接）＋ 版本回到 11，再用 012 补出 v12 的旧两表结构 */
function createV12Db(path: string): Db {
  const d = temp.track(openDatabase(path));
  d.exec("DROP TABLE IF EXISTS practice_samples");
  d.exec("DROP TABLE IF EXISTS practice_free_pieces");
  d.exec("DROP TABLE IF EXISTS practice_style_packs");
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1",
    "character",
    "旧角色",
    T1,
    T1,
  );
  setUserVersion(d, 11);
  runMigrations(d, { migrations: [migration012], dbPath: path }); // v11 → v12：旧两表
  // 真实 v12 库持有的旧索引：012 修订后不再自己建它（见该文件头注释），故此处**显式造出**——
  // 不造的话 013 的 `DROP INDEX IF EXISTS` 只走 no-op 分支，删除动作实际未被覆盖。
  // 名字与 `LEGACY_SAMPLE_INDEX` 同名（下面的迁移前断言即锁住这条）。
  d.exec("CREATE INDEX IF NOT EXISTS idx_practice_samples_target ON practice_samples (target_id)");
  d.prepare(
    "INSERT INTO practice_targets (id, name, observation, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
  ).run("pt-legacy", "旧目标", null, T1, T1);
  d.prepare(
    `INSERT INTO practice_samples (id, target_id, source_kind, source_label, text, draft, feedback, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run("ps-legacy", "pt-legacy", "paste", "旧样本", "旧范文", "", null, T1, T1);
  return d;
}

beforeEach(() => {
  db = temp.open(); // 空库路径：CREATE_TABLES_SQL 建出全部表（user_version = 0）
});

describe("迁移 013（v12 → v13：练习模型重建）", () => {
  it("旧两表与旧索引被 DROP、样本表换为新形状（三表结构对等见 index.test.ts）", () => {
    const migratedPath = join(temp.dir, "migrated.db");
    db = createV12Db(migratedPath);
 // 前置：v12 结构 = 旧两表（旧形状）+ 旧索引，自由练习与素材包两表尚不存在
    expect(tableNames(db)).toEqual(expect.arrayContaining([...LEGACY_TABLES]));
    expect(tableStructure(db, "practice_samples").columns.map((c) => c.name)).toContain("target_id");
    expect(sampleIndexNames(db)).toContain(LEGACY_SAMPLE_INDEX);
    for (const table of PRACTICE_TABLES.filter((t) => t !== "practice_samples")) {
      expect(tableStructure(db, table).columns, `${table} 迁移前应不存在`).toEqual([]);
    }

    const { applied } = runMigrations(db, { dbPath: migratedPath });
    expect(applied.map((m) => m.version)).toEqual([13, 14, 15, 16, 17, 18]); // 013 练习重建 + 014 码字日统计表 + 015 快照表 + 016 推演三表 + 017 批注表 + 018 批注 kind
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

 // 旧结构拆除：旧目标表不存在、样本表换为新形状（旧索引随之消失）
    expect(tableNames(db)).not.toContain("practice_targets");
    expect(tableStructure(db, "practice_samples").columns.map((c) => c.name)).not.toContain("target_id");
    expect(sampleIndexNames(db)).not.toContain(LEGACY_SAMPLE_INDEX);
    expect(tableStructure(db, "practice_samples").indexes).toEqual([]);
  });

  it("v12 库跑迁移：旧行随旧表消失、既有表数据完好、三表可写可读；重跑与回退版本重跑均幂等", () => {
    closeDatabase(db);
    const migratedPath = join(temp.dir, "v12.db");
    db = createV12Db(migratedPath);
    expect(getUserVersion(db)).toBe(12);

    runMigrations(db, { dbPath: migratedPath });
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
 // 纯 DDL 无数据搬移：旧模型的样本行随旧表一并丢弃（旧目标模型无新归属）
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_samples").get() as { c: number }).c).toBe(0);
 // 既有表数据完好（不重建、不搬移）
    expect((db.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c).toBe(1);

 // 迁移 DDL 建出的表列齐全、可写可读（直插，不经 helper）
    db.prepare(
      "INSERT INTO practice_samples (id, work_id, excerpt_label, text, draft, feedback, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("ps-new", "longzu", "节选", "范文", "", null, T1, T1);
    db.prepare(
      `INSERT INTO practice_free_pieces (id, topic, brief, topic_source, draft, feedback, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("pf-new", "", "", "ai", "", null, T1, T1);
    db.prepare("INSERT INTO practice_style_packs (author_id, content, updated_at) VALUES (?, ?, ?)").run(
      "jiangnan",
      "覆盖内容",
      T1,
    );
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_samples").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_free_pieces").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_style_packs").get() as { c: number }).c).toBe(1);

    const afterFirst = PRACTICE_TABLES.map((table) => tableStructure(db, table));

 // 幂等：版本已对齐 → 无 pending（不重放）；手工回退版本重跑 → 不报错且结构不变
    // （013 是**破坏性**重建：重放会把旧形状的 practice_samples 整表 DROP 后再建，故已写入的行不保留——
    //  正常路径不存在这种回退（崩溃由 runMigrations 事务回滚，版本与结构同步），此处只锁结构稳定）
    expect(runMigrations(db, { dbPath: migratedPath }).applied).toEqual([]);
    setUserVersion(db, 12);
    expect(() => runMigrations(db, { dbPath: migratedPath })).not.toThrow();
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(PRACTICE_TABLES.map((table) => tableStructure(db, table))).toEqual(afterFirst);
    expect((db.prepare("SELECT COUNT(*) AS c FROM practice_samples").get() as { c: number }).c).toBe(0);
  });
});