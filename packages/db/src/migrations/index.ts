// 增量迁移脚本目录：每版本一个 `NNN_*.ts`，`export default { version, up }`，本文件按 version 升序聚合；条目 `version` = 目标 `user_version`（v=N → N+1），迁移集**构建期冻结**（tsc 编译进 dist，**无运行时目录读取**）。
// 格式见 docs/db/00-db-index.md §事实源；三态分流 / 每迁移一事务 / 整批前快照 / 重建兜底见 docs/design/10-data-model.md §7；迁移史只由 git log 与 CHANGELOG.md 承载。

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

/** 迁移运行上下文（写文件类迁移需要项目目录：006 的会话 JSONL 导出） */
export interface MigrationContext {
 /** 项目根目录（books/<书名>/；会话文件写在 `<projectRoot>/sessions/`） */
  projectRoot: string;
}

/** 单条增量迁移（version = 迁移完成后 data.db 的 user_version） */
export interface Migration {
  version: number;
 /** 迁移逻辑（DDL/数据变更/文件导出）；抛错 → 该迁移事务整体回滚，版本号不变 */
  up: (db: Db, ctx: MigrationContext) => void;
}

/** 全量迁移集（按 version 升序 002–018：时间轴事件、timepoint 实体化、setting tags、reference、会话出库、
 * ability_panel、document_records、拆解两表与其移除、练习两表与其重建、码字统计、快照、推演三表、批注 + kind）。 */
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
