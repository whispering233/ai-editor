import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const ANNOTATION_KIND_DDL = `
ALTER TABLE annotation_records ADD COLUMN kind TEXT NOT NULL DEFAULT 'general'
`;

function hasColumn(db: Db, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

const migration018: Migration = {
  version: 18,
  up(db: Db) {
    if (hasColumn(db, "annotation_records", "kind")) return;
    db.exec(ANNOTATION_KIND_DDL);
  },
};

export default migration018;
