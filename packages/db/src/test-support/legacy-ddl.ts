export const RELATION_RECORDS_V1_DDL = `
CREATE TABLE relation_records (
  id TEXT PRIMARY KEY, source_type TEXT NOT NULL, source_id TEXT NOT NULL, target_type TEXT NOT NULL,
  target_id TEXT NOT NULL, relation_type TEXT NOT NULL, metadata TEXT, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, deleted_at TEXT
);
`;

export const ENTITIES_V1_DDL = `
CREATE TABLE entities (
  id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook')),
  name TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
`;

export const ENTITIES_V2_DDL = `
CREATE TABLE entities (
  id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook', 'event')),
  name TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', sort_order INTEGER, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, deleted_at TEXT
);
`;

export const ENTITIES_V3_DDL = `
CREATE TABLE entities (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook', 'event', 'timepoint')),
  name TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', sort_order INTEGER, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, deleted_at TEXT
);
`;

export const DELTA_RECORDS_V3_DDL = `
CREATE TABLE delta_records (
  id TEXT PRIMARY KEY, node_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL,
  changes TEXT NOT NULL, description TEXT NOT NULL, "order" INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
`;

export const ANNOTATION_V17_DDL = `
CREATE TABLE annotation_records (
  id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL, quote TEXT NOT NULL, body TEXT NOT NULL,
  author TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);`;
