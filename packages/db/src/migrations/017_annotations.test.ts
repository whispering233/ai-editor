import { beforeEach, describe, expect, it } from "vitest";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { entityCount, tableStructure, tempDb } from "../test-support/index.js";

const T1 = "2026-12-01T10:00:00Z";

let db: Db;
const temp = tempDb("ai-editor-db-migration-017-");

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
  db = temp.open();
});

describe("迁移 017（v16 → v17：段落批注表）", () => {
  it("空库路径与迁移路径建出的 annotation_records 结构逐项一致", () => {
    const fresh = temp.track(openDatabase(join(temp.dir, "fresh.db")));
    const migratedPath = join(temp.dir, "migrated.db");
    closeDatabase(db);
    db = createV16Db(migratedPath);
    try {
      expect(tableStructure(db, "annotation_records").columns).toEqual([]);

      const { applied } = runMigrations(db, { dbPath: migratedPath });
      expect(applied.map((m) => m.version)).toEqual([17, 18]);
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

      expect(tableStructure(db, "annotation_records")).toEqual(tableStructure(fresh, "annotation_records"));
      expect(entityCount(db)).toBe(1);
    } finally {
      closeDatabase(fresh);
    }
  });

  it("重跑幂等：版本已对齐无 pending；手工回退版本重跑不报错且结构不变", () => {
    const migratedPath = join(temp.dir, "rerun.db");
    try {
      closeDatabase(db);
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
