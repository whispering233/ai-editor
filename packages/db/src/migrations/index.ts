import type { Db } from "../connection.js";
import migration002 from "./002_event_timeline.js";
import migration003 from "./003_timepoint.js";
import migration004 from "./004_setting_tags.js";
import migration005 from "./005_reference.js";
import migration006 from "./006_sessions_jsonl.js";
import migration007 from "./007_character_ability_panel.js";
import migration008 from "./008_document_records.js";
import migration009 from "./009_decompose.js";
import migration010 from "./010_decompose_concurrency.js";
import migration011 from "./011_drop_decompose.js";
import migration012 from "./012_practice.js";
import migration013 from "./013_author_practice.js";
import migration014 from "./014_writing_stats.js";
import migration015 from "./015_document_snapshots.js";
import migration016 from "./016_deduction.js";
import migration017 from "./017_annotations.js";
import migration018 from "./018_annotation_kind.js";

export interface MigrationContext {
  projectRoot: string;
}

export interface Migration {
  version: number;
  up: (db: Db, ctx: MigrationContext) => void;
}

export const MIGRATIONS: readonly Migration[] = [
  migration002,
  migration003,
  migration004,
  migration005,
  migration006,
  migration007,
  migration008,
  migration009,
  migration010,
  migration011,
  migration012,
  migration013,
  migration014,
  migration015,
  migration016,
  migration017,
  migration018,
];
