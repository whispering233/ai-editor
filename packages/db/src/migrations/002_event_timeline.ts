import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const ENTITIES_V2_DDL = `
CREATE TABLE entities_v2 (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook', 'event')),
  name        TEXT NOT NULL,
  data        TEXT NOT NULL DEFAULT '{}',
  sort_order  INTEGER,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
)
`;

export default {
  version: 2,
  up: (db: Db) => {
    db.exec(ENTITIES_V2_DDL);
    db.exec(
      `INSERT INTO entities_v2 (id, type, name, data, created_at, updated_at, deleted_at)
       SELECT id, type, name, data, created_at, updated_at, deleted_at FROM entities`,
    );
    db.exec("DROP TABLE entities");
    db.exec("ALTER TABLE entities_v2 RENAME TO entities");
  },
} satisfies Migration;
