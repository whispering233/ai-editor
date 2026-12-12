import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const entities = sqliteTable(
  "entities",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    name: text("name").notNull(),
    data: text("data").notNull().default("{}"),
    sort_order: integer("sort_order"),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
    deleted_at: text("deleted_at"),
  },
  (t) => [
    check(
      "entities_type_check",
      sql`${t.type} IN ('character', 'setting', 'location', 'hook', 'event', 'timepoint', 'reference')`,
    ),
  ],
);

export const relationRecords = sqliteTable(
  "relation_records",
  {
    id: text("id").primaryKey(),
    source_type: text("source_type").notNull(),
    source_id: text("source_id").notNull(),
    target_type: text("target_type").notNull(),
    target_id: text("target_id").notNull(),
    relation_type: text("relation_type").notNull(),
    metadata: text("metadata"),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
    deleted_at: text("deleted_at"),
  },
  (t) => [
    index("idx_relation_source").on(t.source_id).where(sql`${t.deleted_at} IS NULL`),
    index("idx_relation_target").on(t.target_id).where(sql`${t.deleted_at} IS NULL`),
    index("idx_relation_type").on(t.relation_type).where(sql`${t.deleted_at} IS NULL`),
  ],
);

export const deltaRecords = sqliteTable(
  "delta_records",
  {
    id: text("id").primaryKey(),
    node_id: text("node_id").notNull(),
    target_type: text("target_type").notNull(),
    target_id: text("target_id").notNull(),
    changes: text("changes").notNull(),
    description: text("description").notNull(),
    order: integer("order").notNull().default(0),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
    deleted_at: text("deleted_at"),
  },
);

export const documentRecords = sqliteTable(
  "document_records",
  {
    owner_kind: text("owner_kind").notNull(),
    owner_id: text("owner_id").notNull(),
    content: text("content").notNull(),
    content_text: text("content_text").notNull(),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.owner_kind, t.owner_id] })],
);

export const practiceSamples = sqliteTable("practice_samples", {
  id: text("id").primaryKey(),
  work_id: text("work_id"),
  excerpt_label: text("excerpt_label").notNull().default(""),
  text: text("text").notNull(),
  draft: text("draft").notNull().default(""),
  feedback: text("feedback"),
  created_at: text("created_at").notNull(),
  updated_at: text("updated_at").notNull(),
});

export const practiceFreePieces = sqliteTable("practice_free_pieces", {
  id: text("id").primaryKey(),
  topic: text("topic").notNull().default(""),
  brief: text("brief").notNull().default(""),
  topic_source: text("topic_source").notNull(),
  draft: text("draft").notNull().default(""),
  feedback: text("feedback"),
  created_at: text("created_at").notNull(),
  updated_at: text("updated_at").notNull(),
});

export const practiceStylePacks = sqliteTable("practice_style_packs", {
  author_id: text("author_id").primaryKey(),
  content: text("content").notNull(),
  updated_at: text("updated_at").notNull(),
});

export const writingStatsDaily = sqliteTable(
  "writing_stats_daily",
  {
    stat_date: text("stat_date").primaryKey(),
    chars: integer("chars").notNull(),
    updated_at: text("updated_at").notNull(),
  },
  (t) => [check("writing_stats_chars_check", sql`${t.chars} > 0`)],
);

export const documentSnapshots = sqliteTable(
  "document_snapshots",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    owner_kind: text("owner_kind").notNull(),
    owner_id: text("owner_id").notNull(),
    content: text("content").notNull(),
    char_count: integer("char_count").notNull(),
    created_at: text("created_at").notNull(),
  },
  (t) => [index("idx_document_snapshots_owner").on(t.owner_kind, t.owner_id, t.seq)],
);

export const annotationRecords = sqliteTable("annotation_records", {
  id: text("id").primaryKey(),
  chapter_id: text("chapter_id").notNull(),
  quote: text("quote").notNull(),
  body: text("body").notNull(),
  author: text("author").notNull(),
  status: text("status").notNull().default("open"),
  created_at: text("created_at").notNull(),
  updated_at: text("updated_at").notNull(),
  kind: text("kind").notNull().default("general"),
});

export const deductionSessions = sqliteTable("deduction_sessions", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  anchor: text("anchor").notNull(),
  created_at: text("created_at").notNull(),
  updated_at: text("updated_at").notNull(),
});

export const deductionRounds = sqliteTable("deduction_rounds", {
  id: text("id").primaryKey(),
  session_id: text("session_id").notNull(),
  parent_candidate_id: text("parent_candidate_id"),
  params: text("params").notNull(),
  candidates: text("candidates").notNull(),
  selected_candidate_id: text("selected_candidate_id"),
  created_at: text("created_at").notNull(),
});

export const deductionDrafts = sqliteTable("deduction_drafts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  anchor: text("anchor").notNull(),
  chapters: text("chapters").notNull(),
  promoted_at: text("promoted_at"),
  created_at: text("created_at").notNull(),
  updated_at: text("updated_at").notNull(),
});

export const CREATE_TABLES_SQL = `
-- entities：实体表（人物/设定/地点/伏笔/时间轴事件/时间标签点）
CREATE TABLE IF NOT EXISTS entities (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook', 'event', 'timepoint', 'reference')),
  name        TEXT NOT NULL,
  data        TEXT NOT NULL DEFAULT '{}',  -- JSON: 各类型的专属字段
  sort_order  INTEGER,         -- 时间轴线性序（G2 修订）：event 与 timepoint 各类型内线性（各自 0..n-1），其余类型恒为 NULL
  created_at  TEXT NOT NULL,               -- ISO 8601，应用层写入
  updated_at  TEXT NOT NULL,               -- ISO 8601，应用层写入（提案快照比对）
  deleted_at  TEXT             -- 软删标记，NULL 表示未删除；非 NULL 时该实体进入回收站，本体保留可还原
);

-- relation_records：通用关系表
CREATE TABLE IF NOT EXISTS relation_records (
  id            TEXT PRIMARY KEY,
  source_type   TEXT NOT NULL,             -- 端点类型：实体 'character'|'setting'|'location'|'hook'|'event'，大纲节点 'outline_node'
  source_id     TEXT NOT NULL,
  target_type   TEXT NOT NULL,
  target_id     TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  metadata      TEXT,             -- JSON 扩展元数据
  created_at    TEXT NOT NULL,               -- ISO 8601，应用层写入
  updated_at    TEXT NOT NULL,               -- ISO 8601，应用层写入（提案快照比对；软删/还原亦更新）
  deleted_at    TEXT              -- 级联软删标记：仅实体/节点级联删除时写入；
                                  -- 手动删除关系 = 物理删（不置 deleted_at，不进入回收站）
);

-- 索引（补）：k 跳遍历与高频关系查询（部分索引，仅覆盖未软删行）
CREATE INDEX IF NOT EXISTS idx_relation_source ON relation_records(source_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_relation_target ON relation_records(target_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_relation_type   ON relation_records(relation_type) WHERE deleted_at IS NULL;

-- delta_records：属性变更表
CREATE TABLE IF NOT EXISTS delta_records (
  id          TEXT PRIMARY KEY,
  node_id     TEXT NOT NULL,       -- 触发变更的大纲节点
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  changes     TEXT NOT NULL,       -- JSON: [{field, op, from?, to?, value?}]
  description TEXT NOT NULL,       -- 人类可读描述
  "order"     INTEGER NOT NULL DEFAULT 0,  -- 同一节点内多个 Delta 的排序（全局单调递增，服务端生成）
  created_at  TEXT NOT NULL,               -- ISO 8601，应用层写入
  updated_at  TEXT NOT NULL,               -- ISO 8601，应用层写入（提案快照比对）
  deleted_at  TEXT              -- 级联软删标记：仅实体/节点级联删除时写入。
                                -- 可见性联动触发节点与目标实体：任一端软删即不可见
);

-- document_records：块文档表（章正文 / 参考资料正文，2026-09）
CREATE TABLE IF NOT EXISTS document_records (
  owner_kind   TEXT NOT NULL,   -- 'chapter' | 'reference'（枚举值少且稳定，不加 CHECK）
  owner_id     TEXT NOT NULL,   -- 'ch-*'（章节点 id）| 'ref-*'（参考资料实体 id）
  content      TEXT NOT NULL,   -- 块数组 JSON 字符串（真相；服务端读路径不解析）
  content_text TEXT NOT NULL,   -- 服务端派生的轻量 md 投影（AI 读取/列表摘要/搜索/字数）
  created_at   TEXT NOT NULL,   -- ISO 8601，应用层写入
  updated_at   TEXT NOT NULL,   -- ISO 8601，应用层写入（版本戳：多标签页防覆盖）
  PRIMARY KEY (owner_kind, owner_id)   -- 一 owner 一行（upsert 覆盖，行随 owner 生命周期）
);

-- practice_samples：范文样本（练习工作区专属，2026-10）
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

-- practice_free_pieces：自由练习篇（练习工作区专属，2026-10）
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

-- practice_style_packs：风格说明素材包（2026-10）
CREATE TABLE IF NOT EXISTS practice_style_packs (
  author_id  TEXT PRIMARY KEY,            -- 预置作家 id（shared AUTHOR_CATALOG 的键）
  content    TEXT NOT NULL,               -- 用户对作家风格说明的覆盖（上限 = 常量 MAX_PRACTICE_STYLE_PACK_CHARS）
  updated_at TEXT NOT NULL                -- 无覆盖 = 无行（读侧回退 shared 常量里的预置文本）
);

-- writing_stats_daily：码字日统计（小说工作区专属，2026-11）
CREATE TABLE IF NOT EXISTS writing_stats_daily (
  stat_date  TEXT PRIMARY KEY,   -- 服务端本地日 YYYY-MM-DD（不带时区）
  chars      INTEGER NOT NULL CHECK (chars > 0),  -- 当日累计新增正文字数（只加正增量）
  updated_at TEXT NOT NULL       -- 最后一次累计写入时刻（ISO 8601）
);

-- document_snapshots：章正文历史快照（2026-11）
CREATE TABLE IF NOT EXISTS document_snapshots (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,  -- 自增排序键（同秒多次保存不会打乱顺序）
  owner_kind TEXT NOT NULL,    -- 'chapter'（本期只压章正文）
  owner_id   TEXT NOT NULL,    -- 章节点 id
  content    TEXT NOT NULL,    -- 被覆盖的旧块数组 JSON 字符串
  char_count INTEGER NOT NULL, -- 该快照正文字数（恢复时投影由服务端重算）
  created_at TEXT NOT NULL     -- ISO 8601，应用层写入
);

CREATE INDEX IF NOT EXISTS idx_document_snapshots_owner ON document_snapshots (owner_kind, owner_id, seq);

-- annotation_records：段落批注（小说工作区专属，2026-12）
CREATE TABLE IF NOT EXISTS annotation_records (
  id         TEXT PRIMARY KEY,     -- 'ann-*'
  chapter_id TEXT NOT NULL,        -- 章节点 id（只收 chapter）
  quote      TEXT NOT NULL,        -- 锚点原句（位置由客户端现算，不存偏移）
  body       TEXT NOT NULL,        -- 意见正文（纯文本）
  author     TEXT NOT NULL,        -- 'ai'（v1 唯一值）
  status     TEXT NOT NULL DEFAULT 'open',  -- open / resolved / dismissed
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'general'  -- 意见类型（无 CHECK；加类型不迁移）
);

-- deduction_sessions：剧情推演会话（小说工作区专属，2026-11）
CREATE TABLE IF NOT EXISTS deduction_sessions (
  id         TEXT PRIMARY KEY,   -- 'dd-*'
  name       TEXT NOT NULL,      -- 上限 = 常量 MAX_DEDUCTION_NAME_CHARS
  anchor     TEXT NOT NULL,      -- 起点 JSON：{ kind:'outline', chapter_id } | { kind:'draft', draft_id, chapter_id }
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL       -- 只随改名推进（轮次写入不碰本表，见 70-deduction.md §3.2 的工具面边界）
);

-- deduction_rounds：推演轮次（一轮 = 三条同刻同构的候选，2026-11）
CREATE TABLE IF NOT EXISTS deduction_rounds (
  id                    TEXT PRIMARY KEY,  -- 'dr-*'
  session_id            TEXT NOT NULL,     -- 所属推演（无 FK；同推演的轮次一次全读）
  parent_candidate_id   TEXT,              -- NULL = 根轮；否则 = 上一轮某个候选 id（'dc-*'）
  params                TEXT NOT NULL,     -- 本轮参数快照 JSON（随轮落档，改标签重跑可复现）
  candidates            TEXT NOT NULL,     -- 三条候选 JSON：[{ id, ord, label, chapters[] }]（落库后不可变）
  selected_candidate_id TEXT,              -- 当前选中（NULL = 未选；只保留最后一次）
  created_at            TEXT NOT NULL
);

-- deduction_drafts：副大纲（显式冻结的一条路径，2026-11）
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