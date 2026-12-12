import type { Db } from "../connection.js";
import type { Migration } from "./index.js";
import { nowIso } from "../storage/atomic.js";

const migration004: Migration = {
  version: 4,
  up(db: Db) {
    const rows = db
      .prepare("SELECT id, data FROM entities WHERE type = 'setting'")
      .all() as Array<{ id: string; data: string }>;
    const update = db.prepare("UPDATE entities SET data = ?, updated_at = ? WHERE id = ?");
    const stamp = nowIso();
    for (const row of rows) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(row.data);
      } catch {
        continue;
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
      const rec = parsed as Record<string, unknown>;
      const rules = rec.rules;
      if (!Array.isArray(rules) || rules.length === 0 || !rules.every((t) => typeof t === "string")) {
        continue;
      }
      const existing = Array.isArray(rec.tags) ? (rec.tags as string[]).filter((t) => typeof t === "string") : [];
      rec.tags = [...existing, ...(rules as string[])];
      delete rec.rules;
      update.run(JSON.stringify(rec), stamp, row.id);
    }
  },
};

export default migration004;
