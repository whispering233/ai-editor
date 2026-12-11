// @whispering233/ai-editor-db 连接与事务管理
//
// better-sqlite3 为同步 API（架构选型：内嵌零配置、同步简单可靠）。
// 持久化语义：WAL 模式 + synchronous=FULL，写入即时落盘。

import Database from "better-sqlite3";
import { createTables } from "./schema.js";

/** better-sqlite3 连接实例类型 */
export type Db = Database.Database;

/** 打开（或创建）data.db：WAL + `synchronous = FULL`（提交即 fsync 落盘；备份的 `-wal` 变更判定依赖 WAL，见 docs/design/10-data-model.md §11），随后建表（幂等）。 */
export function openDatabase(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = FULL");
  createTables(db);
  return db;
}

/** 关闭数据库连接（同步 API，close 后该连接不可再用；幂等：已关闭则直接返回） */
export function closeDatabase(db: Db): void {
  if (db.open) {
    db.close();
  }
}

/** 事务辅助：fn 正常返回则提交并返回结果，抛错则整体回滚、异常向上传播。基于 better-sqlite3 db.transaction（嵌套
 * 自动升级为 SAVEPOINT）；同步语义——fn 必须是同步函数，异步回调内抛错已在提交后，无法触发回滚。 */
export function withTransaction<T>(db: Db, fn: () => T): T {
  return db.transaction(fn)();
}
