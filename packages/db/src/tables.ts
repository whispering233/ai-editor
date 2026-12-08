// @whispering233/ai-editor-db 表结构声明
//
// **双份声明**：sqliteTable 定义（查询构建/行类型推断用）+ 同文件 CREATE_TABLES_SQL 常量
// （建表执行用，connection.openDatabase → schema.createTables 执行）——两处必须同步，
// 由 schema.test.ts「DDL 与定义对齐」断言锁住（列名/类型/notNull/主键机械比对）。
//
// 边界：
// - JSON 列（data/changes/metadata，及推演三表的 anchor/params/candidates/chapters）一律 **text 模式**，
// 不用 drizzle `mode:'json'`——drizzle 的 json mode 对坏 JSON 直接 JSON.parse 抛错，
// 会打挂整表查询；防御在 queries 的行映射层（entity.ts parseDataColumn）。
// - 对话历史**不在库内**（项目目录 `sessions/*.jsonl`，见 sessions.ts / docs/db/40-db-files.md）。
// - 标识符由 drizzle escapeName 双引号包裹输出（`"order"` 关键字列安全，无需特殊转义）。
// - CHECK 约束与部分索引两处都声明（drizzle 侧供对齐核对；真实建表以 DDL 常量为准）。

import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** entities：实体表（人物/设定/地点/伏笔/时间轴事件/时间标签点/参考资料） */
export const entities = sqliteTable(
  "entities",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    name: text("name").notNull(),
 // data 列保持 text 模式（坏 JSON 防御在行映射层，不用 drizzle json mode）
    data: text("data").notNull().default("{}"),
 // 时间轴线性序（G2 修订）：event 与 timepoint 各类型内线性（各自 0..n-1），其余类型恒为 NULL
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

/** relation_records：通用关系表（含 plot_edge 剧情连线、occurs_in 事件锚定） */
export const relationRecords = sqliteTable(
  "relation_records",
  {
    id: text("id").primaryKey(),
    source_type: text("source_type").notNull(),
    source_id: text("source_id").notNull(),
    target_type: text("target_type").notNull(),
    target_id: text("target_id").notNull(),
    relation_type: text("relation_type").notNull(),
    metadata: text("metadata"), // JSON 扩展元数据（text 模式）
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
    deleted_at: text("deleted_at"),
  },
  (t) => [
 // 3 个部分索引，仅覆盖未软删行
    index("idx_relation_source").on(t.source_id).where(sql`${t.deleted_at} IS NULL`),
    index("idx_relation_target").on(t.target_id).where(sql`${t.deleted_at} IS NULL`),
    index("idx_relation_type").on(t.relation_type).where(sql`${t.deleted_at} IS NULL`),
  ],
);

/** delta_records：属性变更表（"order" 关键字列由 drizzle 双引号转义，标识符安全） */
export const deltaRecords = sqliteTable(
  "delta_records",
  {
    id: text("id").primaryKey(),
    node_id: text("node_id").notNull(), // 触发变更的大纲节点
    target_type: text("target_type").notNull(),
    target_id: text("target_id").notNull(),
    changes: text("changes").notNull(), // JSON: [{field, op, from?, to?, value?}]（text 模式）
    description: text("description").notNull(),
    order: integer("order").notNull().default(0), // 同一节点内多个 Delta 的排序（全局单调递增，服务端生成）
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
    deleted_at: text("deleted_at"),
  },
);

/** chat_messages：已删除（迁移 006：对话历史出库为 `sessions/*.jsonl`，表已 DROP） */

/**
 * document_records：块文档表（章正文 / 参考资料正文，2026-09）——块数组 JSON 为真相 +
 * 服务端派生的纯文本投影；owner 无外键（章在 outline.json、参考资料在 entities，存在性由写入侧守卫），
 * 无 deleted_at（生命周期跟随 owner：软删即不可见、purge 时调用方删行）。
 */
export const documentRecords = sqliteTable(
  "document_records",
  {
    owner_kind: text("owner_kind").notNull(), // 'chapter' | 'reference'（枚举值少且稳定，不加 CHECK）
    owner_id: text("owner_id").notNull(), // 'ch-*'（章节点 id）| 'ref-*'（参考资料实体 id）
    content: text("content").notNull(), // 块数组 JSON 字符串（真相；服务端读路径不解析）
    content_text: text("content_text").notNull(), // 服务端派生的轻量 md 投影（AI 读取/摘要/字数）
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(), // 版本戳：多标签页防覆盖（base_updated_at 比对）
  },
  (t) => [primaryKey({ columns: [t.owner_kind, t.owner_id] })],
);

/**
 * practice_samples：范文样本（练习工作区专属，2026-10）——`kind = "practice"` 的数据，
 * 与小说语义表互不混装（不进 Delta / 关系表 / 回收站）；一工作区 = 一位预置作家，故无归属列。
 * `work_id` 无外键（存在性由写入侧按 shared 预置作品清单守卫）；无 deleted_at（删除 = 物理删）。
 * `feedback` JSON 列保持 **text 模式**（坏 JSON 防御在行映射层，见 queries/practice.ts parseFeedbackColumn）。
 */
export const practiceSamples = sqliteTable("practice_samples", {
  id: text("id").primaryKey(), // 'ps-*'
  work_id: text("work_id"), // 关联预置作品 id（NULL = 「其他」）
  excerpt_label: text("excerpt_label").notNull().default(""), // 片段说明（空串 = 未填）
  text: text("text").notNull(), // 范文快照（不可变）
  draft: text("draft").notNull().default(""), // 用户仿写稿（只有用户能写）
  feedback: text("feedback"), // 点评卡 JSON（AI 产出；NULL = 未点评）
  created_at: text("created_at").notNull(), // ISO 8601，应用层写入
  updated_at: text("updated_at").notNull(),
});

/**
 * practice_free_pieces：自由练习篇（练习工作区专属，2026-10）——题目 + 写作要求 + 用户稿 + 点评卡。
 * 空题目（`topic = ''`）正是「待出题」状态（由出题工具写入）；无 deleted_at（删除 = 物理删）。
 */
export const practiceFreePieces = sqliteTable("practice_free_pieces", {
  id: text("id").primaryKey(), // 'pf-*'
  topic: text("topic").notNull().default(""), // 题目（空串 = 待出题）
  brief: text("brief").notNull().default(""), // 写作要求（空串 = 无）
  topic_source: text("topic_source").notNull(), // 'user' | 'ai'（出题来源；枚举值少且稳定，不加 CHECK）
  draft: text("draft").notNull().default(""), // 用户稿件（只有用户能写）
  feedback: text("feedback"), // 点评卡 JSON（AI 产出；NULL = 未点评）
  created_at: text("created_at").notNull(), // ISO 8601，应用层写入
  updated_at: text("updated_at").notNull(),
});

/**
 * practice_style_packs：风格说明素材包（2026-10）——只存**用户对作家风格说明的覆盖**；
 * 无覆盖 = 无行（读侧回退 shared 预置常量），删除行 = 恢复预置。主键 = shared `AUTHOR_CATALOG` 的键。
 */
export const practiceStylePacks = sqliteTable("practice_style_packs", {
  author_id: text("author_id").primaryKey(), // 预置作家 id
  content: text("content").notNull(), // 用户覆盖内容
  updated_at: text("updated_at").notNull(), // ISO 8601，应用层写入
});

/**
 * writing_stats_daily：码字日统计（小说工作区专属，2026-11）——按作品、按天累计正文新增正字数。
 * 一个 data.db = 一部作品 = 一份统计；无外键 / 无软删 / 无索引（主键即日期，范围查询走主键）。
 * `chars > 0` 是表级 CHECK：只加正增量，空日不建行。
 */
export const writingStatsDaily = sqliteTable(
  "writing_stats_daily",
  {
    stat_date: text("stat_date").primaryKey(), // 服务端本地日 YYYY-MM-DD（不带时区）
    chars: integer("chars").notNull(), // 当日累计新增正文字数（只加正增量）
    updated_at: text("updated_at").notNull(), // 最后一次累计写入时刻（ISO 8601）
  },
  (t) => [check("writing_stats_chars_check", sql`${t.chars} > 0`)],
);

/**
 * document_snapshots：章正文历史快照（2026-11）——保存时把**被覆盖的旧内容**压一份，用于误操作找回。
 * 语义与不变式见 `docs/db/10-db-novel.md`「document_snapshots」：只存 content + char_count
 * （不存 content_text，恢复时由服务端用 shared 派生重算）；`seq` 自增主键是唯一排序键
 * （同秒多次保存也稳定）；无软删——裁剪与章 purge 都是物理删。
 */
export const documentSnapshots = sqliteTable(
  "document_snapshots",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }), // 自增排序键（同秒 / 跨秒都单调）
    owner_kind: text("owner_kind").notNull(), // 'chapter'（本期只压章正文）
    owner_id: text("owner_id").notNull(), // 章节点 id
    content: text("content").notNull(), // 被覆盖的旧块数组 JSON 字符串
    char_count: integer("char_count").notNull(), // 该快照正文字数（content_text 长度；恢复时投影重算）
    created_at: text("created_at").notNull(), // ISO 8601，应用层写入
  },
  (t) => [index("idx_document_snapshots_owner").on(t.owner_kind, t.owner_id, t.seq)],
);

/**
 * annotation_records：段落批注（小说工作区专属，2026-12）——AI 审稿意见的**锚点 + 一句话意见**。
 * 语义与不变式见 `docs/design/95-annotations.md`、`docs/db/10-db-novel.md`「annotation_records」：
 * - 锚点唯一依据 = `quote`（AI 引用的原句）；**不存位置**（无 block_id / from / to——位置由客户端按当前
 *   文档现算，存下来就会与正文漂移、成为第二份真相）
 * - `author` 先留（v1 只有 `ai`；作者写批注是未排期能力）；`status` 三态见 shared `ANNOTATION_STATUSES`
 * - `kind` = 意见类型（4 类 + `general`；无 CHECK，加类型只改 shared 常量、不需要迁移）
 * - 无软删：生命周期跟随章（章软删期间不可见、章 purge 时物理删，同 `document_records`）
 * - 无索引：单书量级 = 章数 × 每轮上限，全扫可接受（与 `entities` 同口径）
 */
export const annotationRecords = sqliteTable("annotation_records", {
  id: text("id").primaryKey(), // 'ann-*'
  chapter_id: text("chapter_id").notNull(), // 章节点 id（只收 chapter，写入侧守卫）
  quote: text("quote").notNull(), // 锚点原句（AI 实际读到的文本；客户端据此现算位置）
  body: text("body").notNull(), // 意见正文（纯文本；上限 = 常量 ANNOTATION_BODY_MAX_CHARS）
  author: text("author").notNull(), // 'ai'（v1 唯一值；列先留）
  status: text("status").notNull().default("open"), // open / resolved / dismissed
  created_at: text("created_at").notNull(), // ISO 8601，应用层写入
  updated_at: text("updated_at").notNull(), // ISO 8601；状态切换也推进
  kind: text("kind").notNull().default("general"), // structure / character / dialogue / prose / general（无 CHECK）
});

/**
 * deduction_sessions：剧情推演会话（小说工作区专属，2026-11）——**沙盒数据结构**，不进小说语义
 * （不参与 Delta / 关系表 / 回收站 / 章序 / 码字统计）。`anchor` 无外键（`chapter_id` 指主大纲的章、
 * `draft_id` 指副大纲，存在性由写入侧守卫）；无 deleted_at（删除 = 物理删）；
 * JSON 列（`anchor`）保持 **text 模式**（防御解析见 queries/deduction.ts parseJsonObject）。
 */
export const deductionSessions = sqliteTable("deduction_sessions", {
  id: text("id").primaryKey(), // 'dd-*'
  name: text("name").notNull(),
  anchor: text("anchor").notNull(), // 起点 JSON（形状单源 = shared DeductionAnchor）
  created_at: text("created_at").notNull(), // ISO 8601，应用层写入
  updated_at: text("updated_at").notNull(), // 只随改名推进（轮次写入不碰本表）
});

/**
 * deduction_rounds：推演轮次（一轮 = 三条同刻同构的候选，2026-11）——`candidates` 落库后**不可变**
 * （对照要同构同刻；改一个字走 draft）；`parent_candidate_id` 无外键（树由本列在内存里重建）；
 * `params` / `candidates` 均为 **text 模式** JSON 列。
 */
export const deductionRounds = sqliteTable("deduction_rounds", {
  id: text("id").primaryKey(), // 'dr-*'
  session_id: text("session_id").notNull(), // 所属推演
  parent_candidate_id: text("parent_candidate_id"), // NULL = 根轮
  params: text("params").notNull(), // 本轮参数快照 JSON
  candidates: text("candidates").notNull(), // 三条候选 JSON：[{ id, ord, label, chapters[] }]
  selected_candidate_id: text("selected_candidate_id"), // NULL = 未选
  created_at: text("created_at").notNull(), // 该轮的排序键（升序 = 树的生成序）
});

/**
 * deduction_drafts：副大纲（显式冻结的一条路径，2026-11）——生成章出生即带最终 `ch-*` id
 * （提升时原样写入 outline.json）；`promoted_at` 非 NULL = 已提升（幂等守卫 + 只读判据）；
 * 与树脱钩（随后续推演/删树不自动变化）；`chapters` 为 text 模式 JSON 列。
 */
export const deductionDrafts = sqliteTable("deduction_drafts", {
  id: text("id").primaryKey(), // 'df-*'
  name: text("name").notNull(), // 允许重名
  anchor: text("anchor").notNull(), // = 推演的 anchor 原样拷贝（不引入第三种锚点）
  chapters: text("chapters").notNull(), // 生成章 JSON：[{ id:'ch-*', title, summary, … }]
  promoted_at: text("promoted_at"), // NULL = 未提升
  created_at: text("created_at").notNull(), // ISO 8601，应用层写入
  updated_at: text("updated_at").notNull(), // ISO 8601，应用层写入
});

/**
 * 全部业务表 + 索引的建表 SQL（幂等：CREATE TABLE/INDEX IF NOT EXISTS）——建表执行的事实来源。
 * 与上方 sqliteTable 定义必须同步（schema.test.ts 对齐断言覆盖）。
 */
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