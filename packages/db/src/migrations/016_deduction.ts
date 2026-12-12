import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const DEDUCTION_TABLES_DDL = `
CREATE TABLE IF NOT EXISTS deduction_sessions (
  id         TEXT PRIMARY KEY,   -- 'dd-*'
  name       TEXT NOT NULL,      -- 上限 = 常量 MAX_DEDUCTION_NAME_CHARS
  anchor     TEXT NOT NULL,      -- 起点 JSON：{ kind:'outline', chapter_id } | { kind:'draft', draft_id, chapter_id }
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL       -- 只随改名推进（轮次写入不碰本表，见 70-deduction.md §3.2 的工具面边界）
);

CREATE TABLE IF NOT EXISTS deduction_rounds (
  id                    TEXT PRIMARY KEY,  -- 'dr-*'
  session_id            TEXT NOT NULL,     -- 所属推演（无 FK；同推演的轮次一次全读）
  parent_candidate_id   TEXT,              -- NULL = 根轮；否则 = 上一轮某个候选 id（'dc-*'）
  params                TEXT NOT NULL,     -- 本轮参数快照 JSON（随轮落档，改标签重跑可复现）
  candidates            TEXT NOT NULL,     -- 三条候选 JSON：[{ id, ord, label, chapters[] }]（落库后不可变）
  selected_candidate_id TEXT,              -- 当前选中（NULL = 未选；只保留最后一次）
  created_at            TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deduction_drafts (
  id          TEXT PRIMARY KEY,  -- 'df-*'
  name        TEXT NOT NULL,     -- 上限 = 常量 MAX_DEDUCTION_NAME_CHARS（允许重名）
  anchor      TEXT NOT NULL,     -- { kind:'outline', chapter_id } | { kind:'draft', draft_id, chapter_id }
  chapters    TEXT NOT NULL,     -- 生成章 JSON：[{ id:'ch-*', title, summary, function?, tension?, tags? }]
  promoted_at TEXT,              -- 非 NULL = 已提升（幂等守卫 + 只读判据）
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
`;

const migration016: Migration = {
  version: 16,
  up(db: Db) {
    db.exec(DEDUCTION_TABLES_DDL);
  },
};

export default migration016;