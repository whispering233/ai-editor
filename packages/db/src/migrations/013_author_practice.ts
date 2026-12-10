// 迁移 013：作家文风练习模型重建——旧两表（practice_targets / practice_samples）换为三表（practice_samples /
// practice_free_pieces / practice_style_packs），2026-10；语义与不变式见 `docs/db/20-db-practice.md`、
// `docs/design/60-practice.md` §5-6——一位预置作家 = 一个练习工作区，样本改挂工作区（`work_id` 可为 NULL）。
// 纯 DDL（**无数据搬移**）：旧行随旧表丢弃（无法机械映射、可重录）。顺序固定 drop 旧索引 → drop 旧样本表 →
// drop 旧目标表 → 建三张新表；幂等 = DROP/CREATE ... IF (NOT) EXISTS + user_version 门控；事务由 runMigrations 保证。

import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

/** v12 旧练习两表的拆除（索引先于表；表已不存在时同样安全） */
const DROP_LEGACY_PRACTICE_DDL = `
DROP INDEX IF EXISTS idx_practice_samples_target;
DROP TABLE IF EXISTS practice_samples;
DROP TABLE IF EXISTS practice_targets;
`;

/** v13 练习三表 DDL（列序与 CREATE_TABLES_SQL 逐字同形；三表无外键、无索引） */
const PRACTICE_TABLES_DDL = `
CREATE TABLE IF NOT EXISTS practice_samples (
  id            TEXT PRIMARY KEY,          -- 'ps-*'
  work_id       TEXT,                      -- 关联预置作品 id（NULL = 「其他」；无 FK，存在性由写入侧守卫）
  excerpt_label TEXT NOT NULL DEFAULT '',  -- 片段说明（空串 = 未填；上限 = 常量 MAX_PRACTICE_EXCERPT_LABEL_CHARS）
  text          TEXT NOT NULL,             -- 范文快照（不可变；上限 = 常量 MAX_PRACTICE_SAMPLE_CHARS）
  draft         TEXT NOT NULL DEFAULT '',  -- 用户仿写稿（**只有用户能写**）
  feedback      TEXT,                      -- 点评卡 JSON（AI 产出；NULL = 未点评）
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_free_pieces (
  id           TEXT PRIMARY KEY,          -- 'pf-*'
  topic        TEXT NOT NULL DEFAULT '',  -- 题目（空串 = 待出题；上限 = 常量 MAX_PRACTICE_TOPIC_CHARS）
  brief        TEXT NOT NULL DEFAULT '',  -- 写作要求（空串 = 无；上限 = 常量 MAX_PRACTICE_BRIEF_CHARS）
  topic_source TEXT NOT NULL,             -- 'user' | 'ai'（出题来源；也是「待出题」状态的判据）
  draft        TEXT NOT NULL DEFAULT '',  -- 用户稿件（**只有用户能写**；上限同仿写稿常量）
  feedback     TEXT,                      -- 点评卡 JSON（AI 产出；NULL = 未点评）
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_style_packs (
  author_id  TEXT PRIMARY KEY,            -- 预置作家 id（shared AUTHOR_CATALOG 的键）
  content    TEXT NOT NULL,               -- 用户对作家风格说明的覆盖（上限 = 常量 MAX_PRACTICE_STYLE_PACK_CHARS）
  updated_at TEXT NOT NULL                -- 无覆盖 = 无行（读侧回退 shared 常量里的预置文本）
);
`;

const migration013: Migration = {
  version: 13,
  up(db: Db) {
    db.exec(DROP_LEGACY_PRACTICE_DDL);
    db.exec(PRACTICE_TABLES_DDL);
  },
};

export default migration013;