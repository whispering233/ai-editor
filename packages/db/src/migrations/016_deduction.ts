// 迁移 016：剧情推演三表（deduction_sessions / deduction_rounds / deduction_drafts），2026-11
//
// 语义与不变式见 `docs/db/schema.md`「剧情推演三表」、设计见 `docs/design/70-deduction.md`：
// 一次推演 = 从某一章出发长出的一棵树（`deduction_rounds` 存每轮三条同刻同构的候选），
// 副大纲（`deduction_drafts`）= 显式冻结的一条路径，与树脱钩。三表**不进**小说语义
// （不参与 Delta / 关系表 / 回收站 / 章序 / 码字统计）。
//
// 纯 DDL 迁移（**无数据搬移**）：旧项目没有推演行，无需回填。
//
// **无外键、无索引**（同 practice 三表先例）：跨表引用（`session_id` / `parent_candidate_id` /
// `selected_candidate_id` / `anchor` 里的章 id）的存在性由写入侧守卫——一次推演几十轮、列表全扫，
// 索引换不来查询收益，反而给「删除 = 物理删」多压一层约束协调成本。
//
// 幂等：CREATE ... IF NOT EXISTS——手工回退版本号后重跑（异常重试路径）不报错；正常路径由
// user_version 门控（版本已到 16 不再执行）。事务由 runMigrations 保证（up + setUserVersion 原子提交）。

import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

/** v16 剧情推演三表 DDL（列序与 CREATE_TABLES_SQL / docs/db/schema.md 逐字同形；三表无外键、无索引） */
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