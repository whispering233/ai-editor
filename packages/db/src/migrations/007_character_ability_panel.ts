import type { AbilityPanelNode } from "@whispering233/ai-editor-shared";
import { ABILITY_PANEL_DATA_KEY } from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import type { Migration } from "./index.js";
import { transformEntityJson } from "./004_setting_tags.js";

const LEGACY_ABILITIES_KEY = "abilities";

const PANEL_ROOT_GROUP_NAME = "能力";

const migration007: Migration = {
  version: 7,
  up(db: Db) {
    transformEntityJson(db, "character", (rec) => {
      const legacy = rec[LEGACY_ABILITIES_KEY];
      if (!Array.isArray(legacy)) return false;
      if (rec[ABILITY_PANEL_DATA_KEY] !== undefined) return false;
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
      return true;
    });
  },
};

export default migration007;
