// 增量迁移脚本目录
//
// **形态**：每个迁移一个 TS 文件（001_xxx.ts → version 1、002_xxx.ts → version 2...），
// 文件内 `export default { version, up }` 形态的 Migration 对象；本目录 index.ts 按
// version 升序聚合导出 MIGRATIONS（tsc 编译进 dist 随包分发，无运行时目录读取——
// 迁移集在构建期冻结，避免「读目录顺序不稳定/漏文件」的运行时不确定性）。
//
// **version 语义**：迁移完成后 data.db 的 user_version（`setUserVersion(m.version)`）。
// 从 v=N 库升级到 v=N+1 的迁移条目 version = N+1（SCHEMA_VERSION 即目标版本）。
//
// **写法示例**：见 002_event_timeline.ts（首个真实迁移：建新表拷贝改 CHECK，四步换表）。
//
// **执行语义**（runMigrations，见 queries/migration.ts）：
// - 按 version 升序逐个执行，每个迁移一个事务（up + setUserVersion 原子提交）
// - 整批迁移前自动快照 data.db（`data.db.v{n}.{时间戳}.bak`，不覆盖旧备份）
// - 失败 → 该迁移回滚 + 版本停在前一迁移后，下次 open 重试
// - 无迁移路径的旧版本（如 v0 且无 0→1 条目）保持删库重建兜底
//
// **当前状态**：SCHEMA_VERSION = 18；真实迁移 002（v1→v2：entities 表 CHECK 扩为 5 种 +
// sort_order 列，时间轴）、003（v2→v3：entities CHECK 扩 6 种含 timepoint +
// event.data.time_label 迁移为 timepoint 实体 + occurs_at 挂载关系，G2）、
// 004（v3→v4：setting 旧 rules 分类值 → data.tags，仅 data JSON）、005（v4→v5：CHECK 扩
// 'reference'）、006（v5→v6：对话历史出库——chat_messages 导出为 sessions/<id>.jsonl 后 DROP 表）、
// 007（v6→v7：character 旧 abilities[] → ability_panel，仅 data JSON）、
// 008（v7→v8：新增 document_records 块文档表，纯 DDL）、
// 009（v8→v9：新增 decompose_jobs / decompose_batches 拆解两表，纯 DDL）、
// 010（v9→v10：decompose_jobs 新增 concurrency 列（并发段数快照），纯 DDL 且存量行回填 1）、
// 011（v10→v11：DROP 拆解两表——拆解功能已整功能移除，见 CHANGELOG；009/010 保留仅为
// 旧库升级链连续，纯 DDL）、
// 012（v11→v12：新增 practice_targets / practice_samples 练习两表，纯 DDL——旧项目没有
// 练习行，无需回填）、
// 013（v12→v13：作家文风练习模型重建——DROP 旧 practice_targets / 旧 practice_samples
// （含 idx_practice_samples_target），建 practice_samples 新形状 / practice_free_pieces /
// practice_style_packs 三表；纯 DDL，无数据搬移）、
// 014（v13→v14：新增 writing_stats_daily 码字日统计表（按作品、按天累计正增量），纯 DDL——
// 旧项目没有历史统计，无需回填）、
// 015（v14→v15：新增 document_snapshots 章正文历史快照表 + owner 索引，纯 DDL——
// 旧项目没有历史快照，无需回填）、
// 016（v15→v16：新增 deduction_sessions / deduction_rounds / deduction_drafts 剧情推演三表，
// 纯 DDL——旧项目没有推演行，无需回填）、
// 017（v16→v17：新增 annotation_records 段落批注表，纯 DDL——旧项目没有批注行，无需回填）、
// 018（v17→v18：annotation_records 新增 kind 列（意见类型），纯 DDL——存量行回填 general）。
// v0 库无 0→1 迁移条目，仍走删库重建兜底。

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

/** 全量迁移集（按 version 升序：002 时间轴事件、003 时间标签点实体化（G2）、
 * 004 设定分类字段 tags（K2 修订）、005 参考资料 reference、006 对话历史出库、
 * 007 角色能力面板（旧 abilities 标签迁为 ability_panel）、008 块文档表（document_records）、
 * 009 拆解两表（decompose_jobs / decompose_batches）、010 拆解并发快照列（decompose_jobs.concurrency）、
 * 011 移除拆解两表（拆解功能已整功能移除；009/010 保留仅为旧库升级链连续）、
 * 012 练习两表（practice_targets / practice_samples，2026-10）、
 * 013 练习模型重建（旧两表 → practice_samples / practice_free_pieces / practice_style_packs 三表，2026-10）、
 * 014 码字日统计表（writing_stats_daily，2026-11）、
 * 015 章正文历史快照表（document_snapshots，2026-11）、
 * 016 剧情推演三表（deduction_sessions / deduction_rounds / deduction_drafts，2026-11）、
 * 017 段落批注表（annotation_records，2026-12）、
 * 018 段落批注类型列（annotation_records.kind，2026-12）） */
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
