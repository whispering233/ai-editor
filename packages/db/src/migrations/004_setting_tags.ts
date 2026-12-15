import type { Db } from "../connection.js";
import type { Migration } from "./index.js";
import { nowIso } from "../storage/atomic.js";
import { parseJsonObjectColumn } from "../queries/json-columns.js";

export function transformEntityJson(
  db: Db,
  type: string,
  transform: (rec: Record<string, unknown>) => boolean,
): void {
  const rows = db.prepare("SELECT id, data FROM entities WHERE type = ?").all(type) as Array<{ id: string; data: string }>;
  const update = db.prepare("UPDATE entities SET data = ?, updated_at = ? WHERE id = ?");
  const stamp = nowIso();
  for (const row of rows) {
    const rec = parseJsonObjectColumn<Record<string, unknown>>(row.data);
    if (rec === null || !transform(rec)) continue;
    update.run(JSON.stringify(rec), stamp, row.id);
  }
}

const migration004: Migration = {
  version: 4,
  up(db: Db) {
    transformEntityJson(db, "setting", (rec) => {
      const rules = rec.rules;
      if (!Array.isArray(rules) || rules.length === 0 || !rules.every((t) => typeof t === "string")) return false;
      const existing = Array.isArray(rec.tags) ? (rec.tags as string[]).filter((t) => typeof t === "string") : [];
      rec.tags = [...existing, ...(rules as string[])];
      delete rec.rules;
      return true;
    });
  },
};

export default migration004;
