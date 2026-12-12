import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const WRITING_STATS_DDL = `
CREATE TABLE IF NOT EXISTS writing_stats_daily (
  stat_date  TEXT PRIMARY KEY,   -- 服务端本地日 YYYY-MM-DD（不带时区）
  chars      INTEGER NOT NULL CHECK (chars > 0),  -- 当日累计新增正文字数（只加正增量）
  updated_at TEXT NOT NULL       -- 最后一次累计写入时刻（ISO 8601）
);
`;

const migration014: Migration = {
  version: 14,
  up(db: Db) {
    db.exec(WRITING_STATS_DDL);
  },
};

export default migration014;