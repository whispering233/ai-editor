// 迁移 010：decompose_jobs 新增 concurrency 列（拆解并发段数快照，2026-09）
// **历史迁移（拆解功能已整功能移除，见 CHANGELOG）**：本迁移与 009 保留只为旧库升级链连续（v8 → v9 →
// v10 → v11；011 再把两表 DROP）。纯 DDL（无数据搬移）；存量 job 行由 `DEFAULT 1` 回填（历史 job 本就
// 串行，回填 1 是事实口径）。幂等：`ALTER TABLE ADD COLUMN` 无 `IF NOT EXISTS` ⇒ 写前必须查
// `PRAGMA table_info`，列已在即跳过；事务由 runMigrations 保证（正常路径另有 user_version 门控）。

import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

/** v10 新增列 DDL（列序：紧跟 batch_target_chars，与 CREATE_TABLES_SQL 一致） */
const DECOMPOSE_CONCURRENCY_DDL = `
ALTER TABLE decompose_jobs ADD COLUMN concurrency INTEGER NOT NULL DEFAULT 1
`;

/** 表上是否已有某列（幂等守卫：ALTER TABLE ADD COLUMN 无 IF NOT EXISTS） */
function hasColumn(db: Db, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

const migration010: Migration = {
  version: 10,
  up(db: Db) {
    if (hasColumn(db, "decompose_jobs", "concurrency")) return;
    db.exec(DECOMPOSE_CONCURRENCY_DDL);
  },
};

export default migration010;
