import { beforeEach, describe, expect, it } from "vitest";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { tableStructure, tempDb } from "../test-support/index.js";

const T1 = "2026-11-01T10:00:00Z";

const DEDUCTION_TABLES = ["deduction_sessions", "deduction_rounds", "deduction_drafts"] as const;

let db: Db;
const temp = tempDb("ai-editor-db-migration-016-");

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
  db = temp.open();
});

describe("迁移 016（v15 → v16：剧情推演三表）", () => {
  it("重跑幂等：版本已对齐无 pending；手工回退版本重跑不报错且结构不变", () => {
    const migratedPath = join(temp.dir, "rerun.db");
    try {
      closeDatabase(db);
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
