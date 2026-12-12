import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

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
