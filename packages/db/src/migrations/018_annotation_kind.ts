// 迁移 018：段落批注加 kind（意见类型），2026-12
//
// v17 → v18：给 annotation_records 补一列 `kind`（structure / character / dialogue / prose / general）。
// 纯 DDL，无数据搬移：存量行由 `DEFAULT 'general'` 回填（v1 只有「未分类」，不猜类型）。
//
// **列序**：`ALTER TABLE ADD COLUMN` 只能追加到表末 ⇒ 本列必须同时是 `CREATE_TABLES_SQL` 的末列
// （`017_annotations.test.ts` 对「fresh 与 migrated 列序逐项相等」有硬断言）。
//
// 幂等：`ALTER TABLE ADD COLUMN` 没有 `IF NOT EXISTS`，手工回退版本号后重跑会撞
// `duplicate column name` ⇒ 写前先查 `PRAGMA table_info`（同 010 先例）。事务由 runMigrations 保证。

import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

/** v18 新增列 DDL（追加在表末，与 CREATE_TABLES_SQL 一致） */
const ANNOTATION_KIND_DDL = `
ALTER TABLE annotation_records ADD COLUMN kind TEXT NOT NULL DEFAULT 'general'
`;

/** 表上是否已有某列（幂等守卫：ALTER TABLE ADD COLUMN 无 IF NOT EXISTS） */
function hasColumn(db: Db, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

const migration018: Migration = {
  version: 18,
  up(db: Db) {
    if (hasColumn(db, "annotation_records", "kind")) return;
    db.exec(ANNOTATION_KIND_DDL);
  },
};

export default migration018;
