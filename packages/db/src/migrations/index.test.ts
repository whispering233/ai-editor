import { beforeEach, describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { ensureSchemaCompatible, hasMigrationPath, runMigrations, snapshotDbFile } from "../queries/migration.js";
import { OUTLINE_FILE_NAME, readOutlineFile, writeOutlineFile } from "../storage/outline.js";
import { entityCount, tableNames, tableStructure, tempDb, type TableStructure } from "../test-support/index.js";
import { MIGRATIONS, type Migration } from "./index.js";

let db: Db;
const temp = tempDb("ai-editor-db-migrate-");

const fakeMigrations: Migration[] = [
  { version: 1, up: (d) => d.exec("ALTER TABLE entities ADD COLUMN note TEXT") },
  {
    version: 2,
    up: (d) => d.prepare("UPDATE entities SET note = 'migrated'").run(),
  },
  {
    version: 3,
    up: (d) =>
      d
        .prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
        .run("char-m3", "character", "迁移角色", "2026-08-01T00:00:00Z", "2026-08-01T00:00:00Z"),
  },
];

function seedEntity(d: Db, id = "char-1"): void {
  d.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    id, "character", "旧角色", "2026-08-01T00:00:00Z", "2026-08-01T00:00:00Z",
  );
}

function countEntities(d: Db): number {
  return (d.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c;
}

beforeEach(() => {
  db = temp.open();
});

describe("runMigrations（前向迁移）", () => {
  it("连续迁移链顺序执行：每步 setUserVersion、全部完成后版本对齐、副作用逐级可见", () => {
    seedEntity(db);
    setUserVersion(db, 0);

    const { applied, snapshot } = runMigrations(db, {
      migrations: fakeMigrations,
      targetVersion: 3,
      dbPath: temp.dbPath,
    });

    expect(applied.map((m) => m.version)).toEqual([1, 2, 3]);
    expect(getUserVersion(db)).toBe(3);
    const cols = db.prepare("PRAGMA table_info(entities)").all() as Array<{ name: string }>;
    expect(cols.some((c) => c.name === "note")).toBe(true);
    const row = db.prepare("SELECT note FROM entities WHERE id = ?").get("char-1") as { note: string };
    expect(row.note).toBe("migrated");
    expect(countEntities(db)).toBe(2);
    expect(snapshot).toMatch(/data\.db\.v0\.\d{8}T\d{6}\.\d{3}Z\.bak$/);
    expect(existsSync(snapshot!)).toBe(true);
    const snapDb = openDatabase(snapshot!);
    try {
      expect(getUserVersion(snapDb)).toBe(0);
      expect(countEntities(snapDb)).toBe(1);
    } finally {
      closeDatabase(snapDb);
    }
  });

  it("版本已对齐时无 pending → 不执行不快照（幂等）", () => {
    setUserVersion(db, SCHEMA_VERSION);
    const { applied, snapshot } = runMigrations(db, { migrations: fakeMigrations, dbPath: temp.dbPath });
    expect(applied).toEqual([]);
    expect(snapshot).toBeNull();
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
  });

  it("targetVersion 以下的条目不执行（只迁移到目标版本）", () => {
    seedEntity(db);
    const { applied } = runMigrations(db, { migrations: fakeMigrations, targetVersion: 2, dbPath: temp.dbPath });
    expect(applied.map((m) => m.version)).toEqual([1, 2]);
    expect(getUserVersion(db)).toBe(2);
    expect(countEntities(db)).toBe(1);
  });
});

describe("runMigrations 失败回滚（原子性）", () => {
  it("某迁移抛错 → 该迁移事务整体回滚（副作用与版本号均不落）、后续不执行、快照保留", () => {
    seedEntity(db);
    const failing: Migration[] = [
      { version: 1, up: (d) => d.exec("ALTER TABLE entities ADD COLUMN note TEXT") },
      {
        version: 2,
        up: (d) => {
          d.prepare("UPDATE entities SET note = 'boom'").run();
          throw new Error("migration boom");
        },
      },
      { version: 3, up: (d) => seedEntity(d, "char-m3") },
    ];

    expect(() => runMigrations(db, { migrations: failing, targetVersion: 3, dbPath: temp.dbPath })).toThrow("migration boom");
    expect(getUserVersion(db)).toBe(1);
    const row = db.prepare("SELECT note FROM entities WHERE id = ?").get("char-1") as { note: string | null };
    expect(row.note).toBeNull();
    expect(countEntities(db)).toBe(1);
    const snapFiles = readdirSync(temp.dir).filter((f) => /^data\.db\.v0\.\d{8}T\d{6}\.\d{3}Z\.bak$/.test(f));
    expect(snapFiles.length).toBeGreaterThan(0);
  });

  it("失败后重跑：从当前版本续跑（版本停在哪就从哪继续）", () => {
    seedEntity(db);
    const flaky: Migration[] = [
      { version: 1, up: (d) => d.exec("ALTER TABLE entities ADD COLUMN note TEXT") },
      {
        version: 2,
        up: (d) => {
          d.prepare("UPDATE entities SET note = 'migrated'").run();
        },
      },
    ];
    const boom: Migration[] = [
      flaky[0],
      {
        version: 2,
        up: (d) => {
          d.prepare("UPDATE entities SET note = 'boom'").run();
          throw new Error("boom");
        },
      },
    ];
    expect(() => runMigrations(db, { migrations: boom, targetVersion: 2, dbPath: temp.dbPath })).toThrow("boom");
    expect(getUserVersion(db)).toBe(1);
    const { applied } = runMigrations(db, { migrations: flaky, targetVersion: 2, dbPath: temp.dbPath });
    expect(applied.map((m) => m.version)).toEqual([2]);
    expect(getUserVersion(db)).toBe(2);
    const row = db.prepare("SELECT note FROM entities WHERE id = ?").get("char-1") as { note: string };
    expect(row.note).toBe("migrated");
  });
});

describe("hasMigrationPath（纯函数）", () => {
  it("连续链 true / 断链 false / 空迁移 false / 目标已达成 true", () => {
    expect(hasMigrationPath(0, 3, fakeMigrations)).toBe(true);
    expect(hasMigrationPath(1, 3, fakeMigrations)).toBe(true);
    expect(hasMigrationPath(0, 2, [fakeMigrations[0], fakeMigrations[2]])).toBe(false);
    expect(hasMigrationPath(0, 1, [])).toBe(false);
    expect(hasMigrationPath(0, 2, [])).toBe(false);
    expect(hasMigrationPath(3, 3, fakeMigrations)).toBe(true);
  });

  it("超出 targetVersion 的条目不影响路径判定", () => {
    const withExtra = [...fakeMigrations, { version: 5, up: () => {} }];
    expect(hasMigrationPath(0, 3, withExtra)).toBe(true);
  });
});

describe("snapshotDbFile（时间戳快照）", () => {
  it("命名含版本号与毫秒时间戳；快照文件保留", () => {
    seedEntity(db);
    const snap1 = snapshotDbFile(temp.dbPath, 0);
    expect(snap1).toMatch(/data\.db\.v0\.\d{8}T\d{6}\.\d{3}Z\.bak$/);
    expect(existsSync(snap1)).toBe(true);
  });
});

const MIGRATED_TABLE_COLUMNS: Record<string, readonly string[]> = {
  practice_samples: ["id", "work_id", "excerpt_label", "text", "draft", "feedback", "created_at", "updated_at"],
  practice_free_pieces: ["id", "topic", "brief", "topic_source", "draft", "feedback", "created_at", "updated_at"],
  practice_style_packs: ["author_id", "content", "updated_at"],
  writing_stats_daily: ["stat_date", "chars", "updated_at"],
  document_snapshots: ["seq", "owner_kind", "owner_id", "content", "char_count", "created_at"],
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
  annotation_records: ["id", "chapter_id", "quote", "body", "author", "status", "created_at", "updated_at", "kind"],
};

const COLUMN_CONTRACTS: Array<[string, string, Partial<TableStructure["columns"][number]>]> = [
  ["practice_samples", "work_id", { notNull: false, defaultValue: null, primaryKeyPosition: 0 }],
  ["practice_samples", "excerpt_label", { notNull: true, defaultValue: "''" }],
  ["practice_free_pieces", "topic", { notNull: true, defaultValue: "''" }],
  ["writing_stats_daily", "stat_date", { type: "TEXT", primaryKeyPosition: 1 }],
  ["writing_stats_daily", "chars", { type: "INTEGER", notNull: true }],
  ["document_snapshots", "seq", { type: "INTEGER", primaryKeyPosition: 1 }],
  ["annotation_records", "status", { defaultValue: "'open'" }],
  ["annotation_records", "kind", { type: "TEXT", notNull: true, defaultValue: "'general'" }],
];

const TABLE_INDEXES: Record<string, TableStructure["indexes"]> = {
  document_snapshots: [
    {
      name: "idx_document_snapshots_owner",
      unique: false,
      partial: false,
      columns: ["owner_kind", "owner_id", "seq"],
    },
  ],
};

function dirtyOutlineTree(): OutlineFileTree {
  const at = "2026-08-01T00:00:00Z";
  return {
    id: "root",
    type: "root",
    schema_version: 1,
    children: [
      { id: "vol-1", type: "volume", title: "第一卷", updated_at: at, children: [
        { id: "ch-1", type: "chapter", title: "第一章", updated_at: at, children: [] },
      ] },
    ],
  };
}

describe("MIGRATIONS 版本链", () => {
  it("迁移集恰好是 v2→v18 的连续链（无缺版、无重复、无越界），终点 = SCHEMA_VERSION", () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual([
      2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
    expect(SCHEMA_VERSION).toBe(18);
  });
});

describe("迁移幂等（回退版本重跑）", () => {
  it.each([11, 12, 13, 14, 15, 16, 17])(
    "user_version=%i 回退后重跑：不抛错、版本回到终点且表结构不变",
    (version) => {
      const path = join(temp.dir, `rerun-${version}.db`);
      const d = temp.track(openDatabase(path));
      runMigrations(d, { dbPath: path });
      const before = tableNames(d).map((name) => [name, tableStructure(d, name)] as const);
      setUserVersion(d, version);
      expect(() => runMigrations(d, { dbPath: path })).not.toThrow();
      expect(getUserVersion(d)).toBe(SCHEMA_VERSION);
      expect(tableNames(d).map((name) => [name, tableStructure(d, name)] as const)).toEqual(before);
    },
  );
});

describe("建库路径（CREATE_TABLES_SQL）与迁移路径的 schema 对等", () => {
  it("v12 库跑 013→018：9 张表的列序 / 类型 / NOT NULL / 缺省 / 主键 / 索引与新建库逐项一致", () => {
    const migratedPath = join(temp.dir, "migrated.db");
    const migrated = temp.track(openDatabase(migratedPath));
    migrated.exec(`
      DROP TABLE IF EXISTS practice_samples;
      DROP TABLE IF EXISTS practice_free_pieces;
      DROP TABLE IF EXISTS practice_style_packs;
      DROP TABLE IF EXISTS writing_stats_daily;
      DROP TABLE IF EXISTS document_snapshots;
      DROP TABLE IF EXISTS deduction_sessions;
      DROP TABLE IF EXISTS deduction_rounds;
      DROP TABLE IF EXISTS deduction_drafts;
      DROP TABLE IF EXISTS annotation_records;
    `);
    migrated
      .prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run("char-1", "character", "旧角色", "2026-08-01T00:00:00Z", "2026-08-01T00:00:00Z");
    setUserVersion(migrated, 12);

    runMigrations(migrated, { dbPath: migratedPath });
    expect(getUserVersion(migrated)).toBe(SCHEMA_VERSION);
    expect(entityCount(migrated)).toBe(1);

    expect(tableNames(migrated)).toEqual(tableNames(db));
    for (const retired of ["chat_messages", "decompose_jobs", "decompose_batches", "practice_targets"]) {
      expect(tableNames(db), retired).not.toContain(retired);
    }
    for (const [table, columns] of Object.entries(MIGRATED_TABLE_COLUMNS)) {
      expect(tableStructure(migrated, table), `${table} 两条路径结构不一致`).toEqual(tableStructure(db, table));
      expect(tableStructure(db, table).columns.map((c) => c.name), table).toEqual(columns);
      expect(tableStructure(db, table).indexes, table).toEqual(TABLE_INDEXES[table] ?? []);
    }
    for (const [table, column, contract] of COLUMN_CONTRACTS) {
      expect(tableStructure(db, table).columns.find((c) => c.name === column), `${table}.${column}`).toMatchObject(
        contract,
      );
    }
  });
});

describe("全新空库短路（user_version=0 且结构 = 当前 DDL）", () => {
  it("只对齐版本号：不重建、不备份、不碰 outline.json，历史迁移建出的表按当前 DDL 缺席", () => {
    writeOutlineFile(temp.dir, dirtyOutlineTree());
    const outlineRawBefore = readFileSync(join(temp.dir, OUTLINE_FILE_NAME), "utf8");

    const { db: active, result } = ensureSchemaCompatible(db, temp.dir, temp.dbPath);

    expect(result.rebuilt).toBe(false);
    expect(result.migrated).toBeUndefined();
    expect(result.backups).toEqual([]);
    expect(active).toBe(db);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    expect(readFileSync(join(temp.dir, OUTLINE_FILE_NAME), "utf8")).toBe(outlineRawBefore);
    expect(readOutlineFile(temp.dir)).toEqual(dirtyOutlineTree());
    expect(readdirSync(temp.dir).filter((f) => f.endsWith(".bak"))).toEqual([]);
    for (const [table, columns] of Object.entries(MIGRATED_TABLE_COLUMNS)) {
      expect(tableStructure(active, table).columns.map((c) => c.name), table).toEqual(columns);
    }
  });
});
