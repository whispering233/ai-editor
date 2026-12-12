import type { Db } from "../connection.js";
import type { Migration } from "./index.js";
import { generateEntityId, generateId } from "@whispering233/ai-editor-shared";
import { nowIso } from "../storage/atomic.js";

const ENTITIES_V3_DDL = `
CREATE TABLE entities_v3 (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook', 'event', 'timepoint')),
  name        TEXT NOT NULL,
  data        TEXT NOT NULL DEFAULT '{}',
  sort_order  INTEGER,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
)
`;

export default {
  version: 3,
  up: (db: Db) => {
    db.exec(ENTITIES_V3_DDL);
    db.exec(
      `INSERT INTO entities_v3 (id, type, name, data, sort_order, created_at, updated_at, deleted_at)
       SELECT id, type, name, data, sort_order, created_at, updated_at, deleted_at FROM entities`,
    );
    db.exec("DROP TABLE entities");
    db.exec("ALTER TABLE entities_v3 RENAME TO entities");

    const now = nowIso();

    const events = db
      .prepare(
        `SELECT id, data FROM entities WHERE type = 'event' AND deleted_at IS NULL
         ORDER BY sort_order IS NULL, sort_order ASC, id ASC`,
      )
      .all() as Array<{ id: string; data: unknown }>;

    const insertTimepoint = db.prepare(
      `INSERT INTO entities (id, type, name, data, sort_order, created_at, updated_at)
       VALUES (?, 'timepoint', ?, '{}', ?, ?, ?)`,
    );
    const insertOccursAt = db.prepare(
      `INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at)
       VALUES (?, 'timepoint', ?, 'event', ?, 'occurs_at', ?, ?)`,
    );
    const updateEventData = db.prepare("UPDATE entities SET data = ?, updated_at = ? WHERE id = ?");

    const timepointByLabel = new Map<string, string>();
    let nextOrder = 0;

    for (const event of events) {
      let parsed: unknown = null;
      if (typeof event.data === "string") {
        try {
          parsed = JSON.parse(event.data);
        } catch {
          parsed = null;
        }
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
      const record = parsed as Record<string, unknown>;
      const label = record.time_label;
      if (typeof label !== "string" || label.trim() === "") continue;
      const name = label.trim();

      let tpId = timepointByLabel.get(name);
      if (tpId === undefined) {
        tpId = generateEntityId("timepoint");
        timepointByLabel.set(name, tpId);
        insertTimepoint.run(tpId, name, nextOrder, now, now);
        nextOrder += 1;
      }
      insertOccursAt.run(generateId("rel-"), tpId, event.id, now, now);
      delete record.time_label;
      updateEventData.run(JSON.stringify(record), now, event.id);
    }
  },
} satisfies Migration;
