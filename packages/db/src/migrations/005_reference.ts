import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const ENTITIES_V5_DDL = `
CREATE TABLE entities_v5 (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook', 'event', 'timepoint', 'reference')),
  name        TEXT NOT NULL,
  data        TEXT NOT NULL DEFAULT '{}',
  sort_order  INTEGER,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
)
`;

const migration005: Migration = {
  version: 5,
  up(db: Db) {
    db.exec(ENTITIES_V5_DDL);
    db.exec(
      `INSERT INTO entities_v5 (id, type, name, data, sort_order, created_at, updated_at, deleted_at)
       SELECT id, type, name, data, sort_order, created_at, updated_at, deleted_at FROM entities`,
    );
    db.exec("DROP TABLE entities");
    db.exec("ALTER TABLE entities_v5 RENAME TO entities");
  },
};

export default migration005;
