import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const DECOMPOSE_CONCURRENCY_DDL = `
ALTER TABLE decompose_jobs ADD COLUMN concurrency INTEGER NOT NULL DEFAULT 1
`;

function hasColumn(db: Db, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

const migration010: Migration = {
  version: 10,
  up(db: Db) {
    if (hasColumn(db, "decompose_jobs", "concurrency")) return;
    db.exec(DECOMPOSE_CONCURRENCY_DDL);
  },
};

export default migration010;
