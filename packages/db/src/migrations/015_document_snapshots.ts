import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const DOCUMENT_SNAPSHOTS_DDL = `
CREATE TABLE IF NOT EXISTS document_snapshots (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,  -- 自增排序键（同秒多次保存不会打乱顺序）
  owner_kind TEXT NOT NULL,    -- 'chapter'（本期只压章正文）
  owner_id   TEXT NOT NULL,    -- 章节点 id
  content    TEXT NOT NULL,    -- 被覆盖的旧块数组 JSON 字符串
  char_count INTEGER NOT NULL, -- 该快照正文字数（恢复时投影由服务端重算）
  created_at TEXT NOT NULL     -- ISO 8601，应用层写入
);

CREATE INDEX IF NOT EXISTS idx_document_snapshots_owner ON document_snapshots (owner_kind, owner_id, seq);
`;

const migration015: Migration = {
  version: 15,
  up(db: Db) {
    db.exec(DOCUMENT_SNAPSHOTS_DDL);
  },
};

export default migration015;