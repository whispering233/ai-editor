import { beforeEach, describe, expect, it } from "vitest";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { tableStructure, tempDb } from "../test-support/index.js";

const T1 = "2026-11-01T10:00:00Z";

let db: Db;
const temp = tempDb("ai-editor-db-migration-015-");

function createV14Db(path: string): Db {
  const d = temp.track(openDatabase(path));
  d.exec("DROP TABLE IF EXISTS document_snapshots");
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
  setUserVersion(d, 14);
  return d;
}

beforeEach(() => {
  db = temp.open();
});

describe("迁移 015（v14 → v15：章正文历史快照表）", () => {
  it("v14 存量库跑迁移：表已建且可写、seq 自增（同秒插入仍递增）、既有表数据完好、重跑幂等", () => {
    closeDatabase(db);
    db = createV14Db(temp.dbPath);
    expect(getUserVersion(db)).toBe(14);

    runMigrations(db, { dbPath: temp.dbPath });
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect((db.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM document_records").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM document_snapshots").get() as { c: number }).c).toBe(0);

    const insert = db.prepare(
      "INSERT INTO document_snapshots (owner_kind, owner_id, content, char_count, created_at) VALUES (?, ?, ?, ?, ?)",
    );
    insert.run("chapter", "ch-1", "[]", 0, T1);
    insert.run("chapter", "ch-1", '[{"id":"b1"}]', 3, T1);
    const seqs = (db.prepare("SELECT seq FROM document_snapshots ORDER BY seq").all() as Array<{ seq: number }>).map(
      (r) => r.seq,
    );
    expect(seqs).toHaveLength(2);
    expect(seqs[1]!).toBeGreaterThan(seqs[0]!);

    const afterFirst = tableStructure(db, "document_snapshots");
    expect(runMigrations(db, { dbPath: temp.dbPath }).applied).toEqual([]);
    setUserVersion(db, 14);
    expect(() => runMigrations(db, { dbPath: temp.dbPath })).not.toThrow();
    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    expect(tableStructure(db, "document_snapshots")).toEqual(afterFirst);
    expect((db.prepare("SELECT COUNT(*) AS c FROM document_snapshots").get() as { c: number }).c).toBe(2);
  });
});
