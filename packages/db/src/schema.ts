// @whispering233/ai-editor-db schema 版本管理与建表入口（DDL 双声明与时间列约定见 docs/db/00-db-index.md §事实源 / §全局字段约定）。

import type Database from "better-sqlite3";
import { CREATE_TABLES_SQL } from "./tables.js";

/** data.db 当前 schema 版本（常量自 v2 起由增量迁移驱动）；演进史不属于注释，见 docs/db/00-db-index.md「事实源」。 */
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
