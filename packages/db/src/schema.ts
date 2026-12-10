// @whispering233/ai-editor-db schema 版本管理与建表入口（T2.1）
//
// 建表 DDL 常量已迁至 tables.ts（双份声明 + 对齐断言），本文件只保留版本工具。
// 时间约定：所有时间列统一 ISO 8601 字符串、由应用层写入，
// 不使用 SQLite 内置 datetime('now')——回收站按 deleted_at 排序需跨 SQLite 与 outline.json 统一格式。

import type Database from "better-sqlite3";
import { CREATE_TABLES_SQL } from "./tables.js";

/**
 * data.db 当前 schema 版本（SCHEMA_VERSION = 2 起由增量迁移驱动）：v2 时间轴事件 → v3 时间点实体化 → v4 setting tags
 * （无 DDL）→ v5 reference → v6 会话出库（chat_messages → JSONL 后 DROP）→ v7 ability_panel（无 DDL）→ v8 document_records
 * → v9 拆解两表 → v10 concurrency → v11 DROP 拆解两表 → v12 练习两表 → v13 练习模型重建 → v14 writing_stats_daily →
 * v15 document_snapshots → v16 推演三表 → v17 annotation_records → v18 kind；逐版口径见 migrations/ 各文件头。 */
export const SCHEMA_VERSION = 18; // +段落批注 kind 列（018，纯 DDL）

/** 建表：执行全部 DDL（CREATE TABLE/INDEX IF NOT EXISTS，定义于 tables.ts），幂等，可重复调用。打开数据库后由 connection.openDatabase 自动调用。 */
export function createTables(db: Database.Database): void {
  db.exec(CREATE_TABLES_SQL);
}

/** 读取 data.db schema 版本（以 PRAGMA user_version 为准判定是否重建） */
export function getUserVersion(db: Database.Database): number {
  return db.pragma("user_version", { simple: true }) as number;
}

/** 写入 data.db schema 版本。首次初始化时写入 SCHEMA_VERSION，与 outline.json / project.json 顶层 schema_version 同步。
 * 入参必须是整数（user_version 为 SQLite 整数 PRAGMA），非整数直接抛错，杜绝模板拼接的注入面。 */
export function setUserVersion(db: Database.Database, version: number): void {
  if (!Number.isInteger(version)) {
    throw new Error(`setUserVersion: version 必须是整数，收到 ${String(version)}`);
  }
  db.pragma(`user_version = ${version}`);
}
