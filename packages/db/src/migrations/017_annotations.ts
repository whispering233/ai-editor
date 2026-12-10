// 迁移 017：段落批注（annotation_records），2026-12
// 语义与不变式见 `docs/design/95-annotations.md`、表结构见 `docs/db/10-db-novel.md`「annotation_records」：批注 =
// AI 对某章某段原文的一句话意见；锚点唯一依据是 `quote`，**不存位置**（block_id / from / to）——位置由客户端现算。
// **无外键、无索引**（同 practice / deduction 先例）：`chapter_id` 指向 `outline.json` 的章节点（跨存储），存在性
// 由写入侧守卫；单书量级 = 章数 × 每轮上限，全扫可接受。纯 DDL、无需回填；幂等 = CREATE ... IF NOT EXISTS + user_version 门控。

import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

/** v17 段落批注 DDL（列序与 CREATE_TABLES_SQL 逐字同形；无外键、无索引） */
const ANNOTATION_TABLES_DDL = `
CREATE TABLE IF NOT EXISTS annotation_records (
  id         TEXT PRIMARY KEY,     -- 'ann-*'
  chapter_id TEXT NOT NULL,        -- 章节点 id（只收 chapter）
  quote      TEXT NOT NULL,        -- 锚点原句（位置由客户端现算，不存偏移）
  body       TEXT NOT NULL,        -- 意见正文（纯文本）
  author     TEXT NOT NULL,        -- 'ai'（v1 唯一值）
  status     TEXT NOT NULL DEFAULT 'open',  -- open / resolved / dismissed
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);`;

const migration017: Migration = {
  version: 17,
  up(db: Db) {
    db.exec(ANNOTATION_TABLES_DDL);
  },
};

export default migration017;
