import type { AbilityPanelNode } from "@whispering233/ai-editor-shared";
import { ABILITY_PANEL_DATA_KEY } from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import type { Migration } from "./index.js";
import { nowIso } from "../storage/atomic.js";

const LEGACY_ABILITIES_KEY = "abilities";

const PANEL_ROOT_GROUP_NAME = "能力";

const migration007: Migration = {
  version: 7,
  up(db: Db) {
    const rows = db
      .prepare("SELECT id, data FROM entities WHERE type = 'character'")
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
      const legacy = rec[LEGACY_ABILITIES_KEY];
      if (!Array.isArray(legacy)) continue;
      if (rec[ABILITY_PANEL_DATA_KEY] !== undefined) continue;
      const labels = legacy
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim())
        .filter((t) => t !== "");
      delete rec[LEGACY_ABILITIES_KEY];
      if (labels.length > 0) {
        const panel: AbilityPanelNode[] = [
          { name: PANEL_ROOT_GROUP_NAME, children: labels.map((name) => ({ name })) },
        ];
        rec[ABILITY_PANEL_DATA_KEY] = panel;
      }
      update.run(JSON.stringify(rec), stamp, row.id);
    }
  },
};

export default migration007;
