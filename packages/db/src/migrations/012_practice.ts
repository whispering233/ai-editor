import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const PRACTICE_TABLES_DDL = `
CREATE TABLE IF NOT EXISTS practice_targets (
  id          TEXT PRIMARY KEY,   -- 'pt-*'
  name        TEXT NOT NULL,      -- 文风目标名（上限 = 当时的常量 MAX_PRACTICE_TARGET_NAME_CHARS，已随旧模型删除）
  observation TEXT,               -- 用户自己观察到的文风特点（可选；上限 = 当时的常量 MAX_PRACTICE_OBSERVATION_CHARS，已删除）
  created_at  TEXT NOT NULL,      -- ISO 8601，应用层写入
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_samples (
  id           TEXT PRIMARY KEY,          -- 'ps-*'
  target_id    TEXT NOT NULL,             -- 'pt-*'（无 FK，存在性由写入侧守卫）
  source_kind  TEXT NOT NULL,             -- 'paste'（MVP 唯一值，不加 CHECK）
  source_label TEXT NOT NULL,             -- 快照来源说明（用户手填）
  text         TEXT NOT NULL,             -- 范文快照（不可变）
  draft        TEXT NOT NULL DEFAULT '',  -- 用户仿写稿（只有用户能写）
  feedback     TEXT,                      -- 点评卡 JSON（AI 产出；NULL = 未点评）
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
`;

const migration012: Migration = {
  version: 12,
  up(db: Db) {
    db.exec(PRACTICE_TABLES_DDL);
  },
};

export default migration012;
