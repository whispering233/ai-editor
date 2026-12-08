// @whispering233/ai-editor-db schema 版本管理与建表入口（T2.1）
//
// 建表 DDL 常量已迁至 tables.ts（双份声明 + 对齐断言），本文件只保留版本工具。
// 时间约定：所有时间列统一 ISO 8601 字符串、由应用层写入，
// 不使用 SQLite 内置 datetime('now')——回收站按 deleted_at 排序需跨 SQLite 与 outline.json 统一格式。

import type Database from "better-sqlite3";
import { CREATE_TABLES_SQL } from "./tables.js";

/**
 * data.db 当前 schema 版本（SCHEMA_VERSION = 2 起由增量迁移驱动）。
 * v1 → v2（时间轴）：entities 表 type CHECK 扩为 5 种（含 event）+ 新增
 * sort_order 列——旧 v1 库经 migrations/002_event_timeline.ts 迁移，新库直接建 v2 结构。
 * v2 → v3（G2 时间标签点实体化）：entities 表 type CHECK 扩为 6 种
 * （含 timepoint）+ 旧 event.data.time_label 由 migrations/003_timepoint.ts 迁移为
 * timepoint 实体 + occurs_at 挂载关系（从 event.data 移除 time_label）。
 * v3 → v4（K2 修订，2026-08）：**无 DDL**——仅 entities.data JSON 数据迁移
 * （setting 的旧 rules 分类值复制到 data.tags 并移除 rules，migrations/004_setting_tags.ts）。
 * v4 → v5（参考资料实体）：entities 表 type CHECK 扩为 7 种（含 reference）
 * （migrations/005_reference.ts，建新表拷数据四步换表）。
 * v5 → v6（对话历史出库）：chat_messages 导出为 `sessions/<id>.jsonl` 后 DROP 表
 * （migrations/006_sessions_jsonl.ts；会话从此不入库）。
 * v6 → v7（角色能力面板，2026-09）：**无 DDL**——character 旧 `abilities[]` 标签
 * 迁为 `ability_panel` 顶层分组「能力」下的叶子（migrations/007_character_ability_panel.ts）。
 * v7 → v8（块文档，2026-09）：新增 `document_records` 表（章正文 / 参考资料正文，
 * 纯 DDL 无数据搬移，migrations/008_document_records.ts）。
 * v8 → v9（拆解小说，2026-09）：新增 `decompose_jobs` / `decompose_batches` 两表
 * （job 状态与批结果暂存，纯 DDL 无数据搬移，migrations/009_decompose.ts）。
 * v9 → v10（拆解并发快照，2026-09）：`decompose_jobs` 新增 `concurrency` 列（建 job 时读取
 * 创作根配置的快照；纯 DDL 无数据搬移，存量行回填 1，migrations/010_decompose_concurrency.ts）。
 * v10 → v11（拆解功能移除，2026-09）：DROP 上述两表（拆解整功能已移除，见 CHANGELOG——
 * 009/010 保留只为旧库升级链连续；纯 DDL 无数据搬移，migrations/011_drop_decompose.ts）。
 * v11 → v12（文风仿写练习，2026-10）：新增 `practice_targets` / `practice_samples` 两表
 * （练习工作区专属，纯 DDL 无数据搬移——旧项目没有练习行，migrations/012_practice.ts）。
 * v12 → v13（作家文风练习改版，2026-10）：DROP 旧 `practice_targets` / 旧 `practice_samples`
 * （含 `idx_practice_samples_target`）→ 建 `practice_samples` 新形状 / `practice_free_pieces` /
 * `practice_style_packs` 三表（一位预置作家 = 一个工作区，旧目标模型被整体替换；
 * 纯 DDL 无数据搬移，migrations/013_author_practice.ts）。
 * v13 → v14（码字日统计，2026-11）：新增 `writing_stats_daily` 表（按作品、按天累计正文
 * 新增正字数；纯 DDL 无数据搬移——旧项目没有历史统计，migrations/014_writing_stats.ts）。
 * v14 → v15（章正文历史快照，2026-11）：新增 `document_snapshots` 表 + owner 索引
 * （保存时压「被覆盖的旧内容」供误操作找回；纯 DDL 无数据搬移——旧项目没有历史快照，
 * migrations/015_document_snapshots.ts）。
 * v15 → v16（剧情推演，2026-11）：新增 `deduction_sessions` / `deduction_rounds` /
 * `deduction_drafts` 三表（推演沙盒的会话 / 轮次 / 副大纲；无外键无索引，纯 DDL 无数据搬移——
 * 旧项目没有推演行，migrations/016_deduction.ts）。
 * v16 → v17（段落批注，2026-12）：新增 `annotation_records` 表（AI 审稿意见的锚点 + 一句话意见；
 * 锚点只存引用原句、不存位置；无外键无索引，纯 DDL 无数据搬移——旧项目没有批注行，
 * migrations/017_annotations.ts）。
 * v17 → v18（批注类型，2026-12）：`annotation_records` 新增 `kind` 列（structure / character /
 * dialogue / prose / general；纯 DDL，存量行回填 general——migrations/018_annotation_kind.ts）。
 */
export const SCHEMA_VERSION = 18; // +段落批注 kind 列（018，纯 DDL）

/**
 * 建表：执行全部 DDL（CREATE TABLE/INDEX IF NOT EXISTS，定义于 tables.ts），幂等，可重复调用。
 * 打开数据库后由 connection.openDatabase 自动调用。
 */
export function createTables(db: Database.Database): void {
  db.exec(CREATE_TABLES_SQL);
}

/** 读取 data.db schema 版本（以 PRAGMA user_version 为准判定是否重建） */
export function getUserVersion(db: Database.Database): number {
  return db.pragma("user_version", { simple: true }) as number;
}

/**
 * 写入 data.db schema 版本。
 * 首次初始化时写入 SCHEMA_VERSION，与 outline.json / project.json 顶层 schema_version 同步。
 * 入参必须是整数（user_version 为 SQLite 整数 PRAGMA），非整数直接抛错，杜绝模板拼接的注入面。
 */
export function setUserVersion(db: Database.Database, version: number): void {
  if (!Number.isInteger(version)) {
    throw new Error(`setUserVersion: version 必须是整数，收到 ${String(version)}`);
  }
  db.pragma(`user_version = ${version}`);
}
