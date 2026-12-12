import { beforeEach, describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { closeDatabase, openDatabase, type Db } from "../connection";
import { tempDb } from "../test-support/index";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema";
import migration009 from "../migrations/009_decompose.js";
import migration010 from "../migrations/010_decompose_concurrency.js";
import { OUTLINE_FILE_NAME, readOutlineFile, writeOutlineFile } from "../storage/outline";
import { ensureSchemaCompatible, runMigrations, SchemaVersionError } from "./migration";

const temp = tempDb("ai-editor-db-migration-");
let dir: string;
let dbPath: string;
let db: Db;

function oldTree(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: 1,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: "2026-08-01T10:00:00Z",
        children: [
          { id: "ch-1", type: "chapter", title: "第一章", updated_at: "2026-08-01T10:00:00Z", children: [] },
        ],
      },
    ],
  };
}

function insertOldEntity(d: Db, id: string): void {
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    id, "character", "旧角色", "2026-08-01T00:00:00Z", "2026-08-01T00:00:00Z",
  );
}

function countEntities(d: Db): number {
  return (d.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c;
}

function tableNames(d: Db): string[] {
  const rows = d
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

function countDocuments(d: Db): number {
  return (d.prepare("SELECT COUNT(*) AS c FROM document_records").get() as { c: number }).c;
}

function insertDocument(d: Db, ownerId: string): void {
  d.prepare(
    "INSERT INTO document_records (owner_kind, owner_id, content, content_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run("chapter", ownerId, "[]", "", "2026-10-01T00:00:00Z", "2026-10-01T00:00:00Z");
}

beforeEach(() => {
  dir = temp.dir;
  dbPath = temp.dbPath;
  db = temp.open();
});

describe("ensureSchemaCompatible 版本匹配", () => {
  it("user_version === SCHEMA_VERSION 时不触发重建，连接原样、数据保留", () => {
    setUserVersion(db, SCHEMA_VERSION);
    insertOldEntity(db, "char-1");
    writeOutlineFile(dir, oldTree());

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);

    expect(result.rebuilt).toBe(false);
    expect(result.backups).toEqual([]);
    expect(active).toBe(db);
    expect(countEntities(active)).toBe(1);
    expect(readOutlineFile(dir)).toEqual(oldTree());
  });
});

describe("ensureSchemaCompatible 版本不匹配 → 删库重建", () => {
  it("user_version=0 的旧库：重建后版本号正确、表空、outline 重置为空树、备份存在且旧连接已关闭", () => {
    insertOldEntity(db, "char-1");
    insertOldEntity(db, "char-2");
    writeOutlineFile(dir, oldTree());

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);

    expect(result.rebuilt).toBe(true);
    expect(result.fromVersion).toBe(0);
    expect(result.toVersion).toBe(SCHEMA_VERSION);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    expect(countEntities(active)).toBe(0);
    expect(readOutlineFile(dir)).toEqual({
      id: "root",
      type: "root",
      schema_version: SCHEMA_VERSION,
      children: [],
    });
    const dbBackup = join(dir, "data.db.v0.bak");
    const outlineBackup = join(dir, "outline.json.v0.bak");
    expect(existsSync(dbBackup)).toBe(true);
    expect(existsSync(outlineBackup)).toBe(true);
    expect(result.backups).toEqual([dbBackup, outlineBackup]);
    expect(db.open).toBe(false);
    expect(active).not.toBe(db);
    closeDatabase(active);
  });

  it("备份文件内容可读：旧库数据在 data.db.v0.bak 中，旧大纲在 outline.json.v0.bak 中", () => {
    insertOldEntity(db, "char-1");
    writeOutlineFile(dir, oldTree());
    const outlineRawBefore = readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8");

    const { db: active } = ensureSchemaCompatible(db, dir, dbPath);
    closeDatabase(active);

    const backupDb = openDatabase(join(dir, "data.db.v0.bak"));
    expect(countEntities(backupDb)).toBe(1);
    closeDatabase(backupDb);
    expect(readFileSync(join(dir, "outline.json.v0.bak"), "utf8")).toBe(outlineRawBefore);
  });

  it("未来版本（user_version=SCHEMA_VERSION+1 > SCHEMA_VERSION）→ 拒绝打开：抛 SchemaVersionError、数据文件未动、无 .bak 备份（堵降级数据丢失）", () => {
    setUserVersion(db, SCHEMA_VERSION + 1);
    insertOldEntity(db, "char-1");
    writeOutlineFile(dir, oldTree());
    const outlineRawBefore = readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8");

    try {
      ensureSchemaCompatible(db, dir, dbPath);
      expect.unreachable("未来版本应拒绝打开");
    } catch (err) {
      expect(err).toBeInstanceOf(SchemaVersionError);
      expect((err as SchemaVersionError).version).toBe(SCHEMA_VERSION + 1);
      expect((err as SchemaVersionError).current).toBe(SCHEMA_VERSION);
      expect((err as Error).message).toContain("高于当前程序版本");
    }
    expect(db.open).toBe(false);
    expect(existsSync(join(dir, "data.db.v5.bak"))).toBe(false);
    expect(existsSync(join(dir, "outline.json.v5.bak"))).toBe(false);
    expect(readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8")).toBe(outlineRawBefore);
    const reopened = openDatabase(dbPath);
    try {
      expect(getUserVersion(reopened)).toBe(SCHEMA_VERSION + 1);
      expect(countEntities(reopened)).toBe(1);
    } finally {
      closeDatabase(reopened);
    }
  });

  it("outline.json 缺失（异常状态）时重建仍成功：跳过备份但重置为空树", () => {
    insertOldEntity(db, "char-1");

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);

    expect(result.rebuilt).toBe(true);
    expect(result.backups).toEqual([join(dir, "data.db.v0.bak")]);
    expect(existsSync(join(dir, "outline.json.v0.bak"))).toBe(false);
    expect(readOutlineFile(dir)).toEqual({
      id: "root",
      type: "root",
      schema_version: SCHEMA_VERSION,
      children: [],
    });
    closeDatabase(active);
  });
});

describe("ensureSchemaCompatible 全新空库（缺 data.db）", () => {
  it("空库 + 表结构为当前 DDL → 只对齐版本号：outline.json 原样、无 .bak、连接原样", () => {
    writeOutlineFile(dir, oldTree());
    const outlineRawBefore = readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8");

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);

    expect(result.rebuilt).toBe(false);
    expect(result.migrated).toBeUndefined();
    expect(result.backups).toEqual([]);
    expect(active).toBe(db);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    expect(readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8")).toBe(outlineRawBefore);
    expect(readOutlineFile(dir)).toEqual(oldTree());
    expect(readdirSync(dir).filter((f) => f.endsWith(".bak"))).toEqual([]);
  });

  it("当前 DDL 的空库但 version=0（结构对、无数据）→ 同样走对齐分支", () => {
    setUserVersion(db, 0);
    writeOutlineFile(dir, oldTree());

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);

    expect(result.rebuilt).toBe(false);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    expect(readOutlineFile(dir)).toEqual(oldTree());
  });

  it("空库但表结构不符（遗留 chat_messages 表）→ 仍走重建兜底：备份 + outline 重置", () => {
    db.exec(
      "CREATE TABLE chat_messages (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)",
    );
    writeOutlineFile(dir, oldTree());

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);

    expect(result.rebuilt).toBe(true);
    expect(result.fromVersion).toBe(0);
    expect(result.backups).toEqual([join(dir, "data.db.v0.bak"), join(dir, "outline.json.v0.bak")]);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    const legacy = active.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_messages'").get();
    expect(legacy).toBeUndefined();
    expect(readOutlineFile(dir)).toEqual({
      id: "root",
      type: "root",
      schema_version: SCHEMA_VERSION,
      children: [],
    });
    closeDatabase(active);
  });

  it("空库但 entities 表为旧 CHECK（4 类型）→ 仍走重建兜底", () => {
    db.exec("DROP TABLE entities");
    db.exec(
      `CREATE TABLE entities (
        id          TEXT PRIMARY KEY,
        type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook')),
        name        TEXT NOT NULL,
        data        TEXT NOT NULL DEFAULT '{}',
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        deleted_at  TEXT
      )`,
    );
    writeOutlineFile(dir, oldTree());

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);

    expect(result.rebuilt).toBe(true);
    expect(() =>
      active
        .prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
        .run("ref-1", "reference", "资料", "2026-08-01T00:00:00Z", "2026-08-01T00:00:00Z"),
    ).not.toThrow();
    closeDatabase(active);
  });
});

describe("迁移 008（v7 → v8：document_records 块文档表）", () => {
  it("v7 库前向迁移：表已建且可写可读、既有表数据完好、重复执行幂等", () => {
    db.exec("DROP TABLE document_records");
    insertOldEntity(db, "char-1");
    setUserVersion(db, 7);

    const { applied } = runMigrations(db, { dbPath });
    expect(applied.map((m) => m.version)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    insertDocument(db, "ch-1");
    expect(countDocuments(db)).toBe(1);
    expect(countEntities(db)).toBe(1);
    const again = runMigrations(db, { dbPath });
    expect(again.applied).toEqual([]);
    expect(countDocuments(db)).toBe(1);
    setUserVersion(db, 7);
    expect(() => runMigrations(db, { dbPath })).not.toThrow();
    expect(countDocuments(db)).toBe(1);
    expect(countEntities(db)).toBe(1);
  });
});

describe("迁移 011（v10 → v11：移除拆解两表）", () => {
  function seedV10(db: Db): void {
    runMigrations(db, { migrations: [migration009, migration010], dbPath });
    expect(getUserVersion(db)).toBe(10);
    db.prepare(
      `INSERT INTO decompose_jobs (id, status, scope_start, scope_end, batch_target_chars, concurrency, model, merge_written, error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run("job-legacy", "paused", 1, 2, 12000, 4, null, null, null, "2026-09-01T00:00:00Z", "2026-09-01T00:00:00Z");
    db.prepare("INSERT INTO decompose_batches (job_id, seq, chapter_ids, status, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      "job-legacy", 1, '["ch-1"]', "done", "2026-09-01T00:00:00Z",
    );
    insertOldEntity(db, "char-1");
  }

  it("v10 存量库前向迁移：两表被 DROP、user_version 对齐当前版本、既有表数据完好、重复执行幂等", () => {
    seedV10(db);
    expect(tableNames(db)).toEqual(expect.arrayContaining(["decompose_jobs", "decompose_batches"]));

    const { applied } = runMigrations(db, { dbPath });
    expect(applied.map((m) => m.version)).toEqual([11, 12, 13, 14, 15, 16, 17, 18]);
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(tableNames(db)).not.toContain("decompose_jobs");
    expect(tableNames(db)).not.toContain("decompose_batches");
    expect(countEntities(db)).toBe(1);

    const again = runMigrations(db, { dbPath });
    expect(again.applied).toEqual([]);
    setUserVersion(db, 10);
    expect(() => runMigrations(db, { dbPath })).not.toThrow();
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(countEntities(db)).toBe(1);
  });

  it("全新空库（createTables 路径）：两表不存在，删表迁移无对象可删", () => {
    expect(tableNames(db)).toEqual(
      [
        "annotation_records",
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
      ],
    );
    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);
    expect(result.rebuilt).toBe(false);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    expect(tableNames(active)).not.toContain("decompose_jobs");
    expect(tableNames(active)).not.toContain("decompose_batches");
  });
});

describe("ensureSchemaCompatible 旧版本有迁移路径", () => {
  it("user_version=0 + 注入迁移链（覆盖到 SCHEMA_VERSION）→ 前向迁移：数据保留、无重建备份、时间戳快照生成", () => {
    const migrations = [
      { version: 1, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN note TEXT") },
      { version: 2, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN extra TEXT") },
      { version: 3, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN third TEXT") },
      { version: 4, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN fourth TEXT") },
      { version: 5, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN fifth TEXT") },
      { version: 6, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN sixth TEXT") },
      { version: 7, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN seventh TEXT") },
      { version: 8, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN eighth TEXT") },
      { version: 9, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN ninth TEXT") },
      { version: 10, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN tenth TEXT") },
      { version: 11, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN eleventh TEXT") },
      { version: 12, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN twelfth TEXT") },
      { version: 13, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN thirteenth TEXT") },
      { version: 14, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN fourteenth TEXT") },
      { version: 15, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN fifteenth TEXT") },
      { version: 16, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN sixteenth TEXT") },
      { version: 17, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN seventeenth TEXT") },
      { version: 18, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN eighteenth TEXT") },
    ];
    insertOldEntity(db, "char-1");
    writeOutlineFile(dir, oldTree());
    const outlineRawBefore = readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8");

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath, { migrations });

    expect(result.rebuilt).toBe(false);
    expect(result.migrated).toBe(true);
    expect(result.fromVersion).toBe(0);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    expect(countEntities(active)).toBe(1);
    expect(readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8")).toBe(outlineRawBefore);
    const cols = active.prepare("PRAGMA table_info(entities)").all() as Array<{ name: string }>;
    expect(cols.some((c) => c.name === "note")).toBe(true);
    expect(cols.some((c) => c.name === "extra")).toBe(true);
    expect(cols.some((c) => c.name === "third")).toBe(true);
    expect(cols.some((c) => c.name === "fourth")).toBe(true);
    expect(existsSync(join(dir, "data.db.v0.bak"))).toBe(false);
    expect(result.backups[0]).toMatch(/data\.db\.v0\.\d{8}T\d{6}\.\d{3}Z\.bak$/);
    closeDatabase(active);
  });

  it("user_version=0 + 默认迁移集（0→3 断链：无 v1 条目）→ 无迁移路径 → 重建兜底（前行为不变）", () => {
    insertOldEntity(db, "char-1");
    writeOutlineFile(dir, oldTree());

    const { db: active, result } = ensureSchemaCompatible(db, dir, dbPath);

    expect(result.rebuilt).toBe(true);
    expect(result.migrated).toBeUndefined();
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    closeDatabase(active);
  });

  it("迁移中途失败（ora-3 S2）→ 连接已关闭（open 未生效，不留句柄）+ 版本停步 + 快照保留", () => {
    const migrations = [
      { version: 1, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN note TEXT") },
      {
        version: 2,
        up: () => {
          throw new Error("migration boom");
        },
      },
      { version: 3, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN third TEXT") },
      { version: 4, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN fourth TEXT") },
      { version: 5, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN fifth TEXT") },
      { version: 6, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN sixth TEXT") },
      { version: 7, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN seventh TEXT") },
      { version: 8, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN eighth TEXT") },
      { version: 9, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN ninth TEXT") },
      { version: 10, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN tenth TEXT") },
      { version: 11, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN eleventh TEXT") },
      { version: 12, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN twelfth TEXT") },
      { version: 13, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN thirteenth TEXT") },
      { version: 14, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN fourteenth TEXT") },
      { version: 15, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN fifteenth TEXT") },
      { version: 16, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN sixteenth TEXT") },
      { version: 17, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN seventeenth TEXT") },
      { version: 18, up: (d: Db) => d.exec("ALTER TABLE entities ADD COLUMN eighteenth TEXT") },
    ];
    insertOldEntity(db, "char-1");

    expect(() => ensureSchemaCompatible(db, dir, dbPath, { migrations })).toThrow("migration boom");
    expect(db.open).toBe(false);
    const reopened = openDatabase(dbPath);
    try {
      expect(getUserVersion(reopened)).toBe(1);
      expect(countEntities(reopened)).toBe(1);
    } finally {
      closeDatabase(reopened);
    }
    const snapFiles = readdirSync(dir).filter((f) => /^data\.db\.v0\.\d{8}T\d{6}\.\d{3}Z\.bak$/.test(f));
    expect(snapFiles.length).toBeGreaterThan(0);
  });
});
