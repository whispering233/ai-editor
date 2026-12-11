// @whispering233/ai-editor-db `queryDb`：native 连接 → drizzle 实例（查询层**唯一**入口，禁止绕过直接 `prepare`——迁移管线除外，见 AGENTS.md「数据库」）。
// 模块级 `WeakMap` 缓存：同连接只构造一次（构造无 I/O，仅省重复分配），连接关闭随键 GC；`$client` 可逆取回 native 连接（事务 / PRAGMA / 迁移走 native）。

import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type Database from "better-sqlite3";

const cache = new WeakMap<Database.Database, BetterSQLite3Database>();

/** 获取 db 的 drizzle 查询实例（同连接缓存；类型为 sync 模式 BetterSQLite3Database） */
export function queryDb(db: Database.Database): BetterSQLite3Database {
  let q = cache.get(db);
  if (q === undefined) {
    q = drizzle(db);
    cache.set(db, q);
  }
  return q;
}