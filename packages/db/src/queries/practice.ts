// @whispering233/ai-editor-db 作家文风练习读写（练习工作区专属；字段契约见 docs/db/20-db-practice.md，语义见 docs/design/60-practice.md §5）：**库写入唯一入口 = 本模块**（禁止绕过直接写表）。
// 口径：物理删（无回收站、删除幂等）；范文 `text` 落库后**不可变**；**每列只有一个写入口**（`draft` = 用户、`feedback` / `topic` / `brief` = AI 工具）；无外键无索引（存在性由写入侧守卫）。
// 返回形态（见 docs/db/20-db-practice.md §三表共同约束）：详情 / 写入 = 存储形态 snake_case、列表 = API 投影 camelCase（投影由本层派生，调用方不复算）。

import { asc, desc, eq, sql } from "drizzle-orm";
import { generateId } from "@whispering233/ai-editor-shared";
import { withTransaction, type Db } from "../connection.js";
import { nowIso } from "../storage/atomic.js";
import { queryDb } from "../query-db.js";
import { parseJsonObjectColumn } from "./json-columns.js";
import { practiceFreePieces, practiceSamples, practiceStylePacks } from "../tables.js";

/** 自由练习篇的题目来源（用户自拟 / AI 出题；空题目 + `ai` = 待出题状态） */
export type PracticeTopicSource = "user" | "ai";

/** 点评卡（AI 产出；结构见 docs/design/60-practice.md §6）——本层不校验卡体，只做 JSON 防御解析 */
export type PracticeFeedback = Record<string, unknown>;

/** practice_samples 行（存储形态；`work_id` 为 NULL = 「其他」，`feedback` 已防御解析） */
export interface PracticeSampleRow {
  id: string; // 'ps-*'
  work_id: string | null;
  excerpt_label: string;
  text: string;
  draft: string;
  feedback: PracticeFeedback | null;
  created_at: string;
  updated_at: string;
}

/** practice_free_pieces 行（存储形态；空 `topic` = 待出题） */
export interface PracticePieceRow {
  id: string; // 'pf-*'
  topic: string;
  brief: string;
  topic_source: PracticeTopicSource;
  draft: string;
  feedback: PracticeFeedback | null;
  created_at: string;
  updated_at: string;
}

/** practice_style_packs 行（存储形态；无行 = 无用户覆盖） */
export interface PracticeStylePackRow {
  author_id: string;
  content: string;
  updated_at: string;
}

/** 样本列表项（API 投影形状：与 `GET /practice/samples` 响应一致，**不含正文与卡体**） */
export interface PracticeSampleSummary {
  id: string;
  workId: string | null;
  excerptLabel: string;
  charCount: number; // 范文快照字符数（SQL length(text)，不返回正文）
  hasDraft: boolean;
  hasFeedback: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 自由练习列表项（API 投影形状：与 `GET /practice/free` 响应一致，**不含稿件与卡体**） */
export interface PracticePieceSummary {
  id: string;
  topic: string;
  brief: string;
  topicSource: PracticeTopicSource;
  charCount: number; // 稿件字符数（SQL length(draft)）
  hasDraft: boolean;
  hasFeedback: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 解析 `feedback` 列：**对象语义**（非法 JSON / 非对象含数组 → null）。 **合法 JSON 对象一律原样返回**（含 `{}`——卡内形状校验在写入侧，读侧不做形状特判）。坏值不静默写回（修复入口 = 重跑点评，
 * 见 docs/api/120-api-practice.md）。解析机制单源 = `json-columns.ts` 的 `parseJsonObjectColumn`。 */
const parseFeedbackColumn = (value: unknown): PracticeFeedback | null =>
  parseJsonObjectColumn<PracticeFeedback>(value);

/** 行映射：列名直映射（同 DDL）+ `feedback` 防御解析 */
function toSampleRow(row: { feedback: string | null } & Omit<PracticeSampleRow, "feedback">): PracticeSampleRow {
  return { ...row, feedback: parseFeedbackColumn(row.feedback) };
}

/** 行映射：列名直映射（同 DDL）+ `feedback` 防御解析 */
function toPieceRow(
  row: { topic_source: string; feedback: string | null } & Omit<PracticePieceRow, "topic_source" | "feedback">,
): PracticePieceRow {
  return { ...row, topic_source: row.topic_source as PracticeTopicSource, feedback: parseFeedbackColumn(row.feedback) };
}

// ============ 范文样本（practice_samples） ============

/** 全工作区样本列表（`GET /practice/samples`）：按 `updated_at` 倒序（同值 id 升序保证稳定）、**只出投影列**——范文
 * 正文与卡体不进内存（charCount 走 SQL）。`hasDraft` = `draft <> ''`；`hasFeedback` = 点评卡防御解析后非 null（读出 `feedback` 列
 * 但不进返回值——坏 JSON 行与详情同口径呈现为「未点评」）。 */
export function listPracticeSamples(db: Db): PracticeSampleSummary[] {
  const rows = queryDb(db)
    .select({
      id: practiceSamples.id,
      workId: practiceSamples.work_id,
      excerptLabel: practiceSamples.excerpt_label,
      charCount: sql<number>`length(${practiceSamples.text})`,
      hasDraft: sql<number>`(${practiceSamples.draft} <> '')`,
      feedback: practiceSamples.feedback,
      createdAt: practiceSamples.created_at,
      updatedAt: practiceSamples.updated_at,
    })
    .from(practiceSamples)
    .orderBy(desc(practiceSamples.updated_at), asc(practiceSamples.id))
    .all();
  return rows.map((row) => ({
    id: row.id,
    workId: row.workId ?? null,
    excerptLabel: row.excerptLabel,
    charCount: row.charCount,
    hasDraft: row.hasDraft === 1,
    hasFeedback: parseFeedbackColumn(row.feedback) !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

/** 按 id 取样本详情（`GET /practice/samples/:id`；含范文全文、稿件与防御解析后的点评卡）；不存在返回 null */
export function getPracticeSample(db: Db, id: string): PracticeSampleRow | null {
  const row = queryDb(db).select().from(practiceSamples).where(eq(practiceSamples.id, id)).get();
  return row === undefined ? null : toSampleRow(row);
}

/** 新建样本（`POST /practice/samples`）：`draft` = 空串、`feedback` = NULL、时间戳应用层给；**范文 `text` 落库后不可变**（无更新入口）；`work_id` / `excerpt_label` 的校验与缺省在写入侧。 */
export function createPracticeSample(
  db: Db,
  input: { workId?: string | null; excerptLabel?: string; text: string },
): PracticeSampleRow {
  const now = nowIso();
  const row: PracticeSampleRow = {
    id: generateId("ps-"),
    work_id: input.workId ?? null,
    excerpt_label: input.excerptLabel ?? "",
    text: input.text,
    draft: "",
    feedback: null,
    created_at: now,
    updated_at: now,
  };
  queryDb(db)
    .insert(practiceSamples)
    .values({
      id: row.id,
      work_id: row.work_id,
      excerpt_label: row.excerpt_label,
      text: row.text,
      draft: row.draft,
      feedback: null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .run();
  return row;
}

/** 「单列写 + 版本戳」的共用骨架（本文件五处写入口的**唯一实现**，见 AGENTS.md「数据库」）：存在性检查**在事务内**先做（不存在 → `null`，无任何写），存在则同一事务内落库并返回本次 `updatedAt`。
 * `apply` 同时拿 `existing`（部分更新用旧值兜底）与版本戳——五处各写一遍时最易漏「推进 `updated_at`」，那会让 `base_updated_at` 冲突保护与「最近编辑」排序同时失真。 */
function writeWithVersionStamp<T>(
  db: Db,
  read: () => T | null,
  apply: (existing: T, updatedAt: string) => void,
): { updatedAt: string } | null {
  return withTransaction(db, () => {
    const existing = read();
    if (existing === null) return null;
    const updatedAt = nowIso();
    apply(existing, updatedAt);
    return { updatedAt };
  });
}

/** 保存仿写稿（`PUT /practice/samples/:id`）——样本侧**唯一的用户写稿入口**（AI 工具面没有写稿工具）：整体覆盖 `draft`（允许空串 = 清空），`text` / `feedback` 不动；并发口径 = 后写覆盖。 */
export function updatePracticeSampleDraft(db: Db, id: string, draft: string): { updatedAt: string } | null {
  return writeWithVersionStamp(db, () => getPracticeSample(db, id), (_, updatedAt) => {
    queryDb(db)
      .update(practiceSamples)
      .set({ draft, updated_at: updatedAt })
      .where(eq(practiceSamples.id, id))
      .run();
  });
}

/** 写入仿写点评卡（`submit_style_feedback` 工具的**唯一**落库入口）——**只写 `feedback`**（JSON 序列化），`text` / `draft` 不动（AI 能写自己的产出，不能写用户的产出）。
 * 卡内形状与引用子串校验在写入侧（提交点评工具），本层只序列化（库层不校验业务形状）。 */
export function updatePracticeFeedback(
  db: Db,
  id: string,
  feedback: PracticeFeedback,
): { updatedAt: string } | null {
  return writeWithVersionStamp(db, () => getPracticeSample(db, id), (_, updatedAt) => {
    queryDb(db)
      .update(practiceSamples)
      .set({ feedback: JSON.stringify(feedback), updated_at: updatedAt })
      .where(eq(practiceSamples.id, id))
      .run();
  });
}

/**
 * 删除样本（`DELETE /practice/samples/:id`）：物理删（练习数据无回收站），行随工作区存续独立。
 * @returns 是否删掉了行（false = 样本不存在，路由层映射 404；重复删除仍返回 false 而不抛错）
 */
export function deletePracticeSample(db: Db, id: string): boolean {
  return queryDb(db).delete(practiceSamples).where(eq(practiceSamples.id, id)).run().changes > 0;
}

// ============ 自由练习（practice_free_pieces） ============

/** 全工作区自由练习列表（`GET /practice/free`）：按 `updated_at` 倒序（同值用 id 升序作稳定次序）、
 * **只出投影列**（`charCount` 走 SQL `length(draft)`，稿件不进内存）；`hasFeedback` 口径同样本列表。 */
export function listPracticePieces(db: Db): PracticePieceSummary[] {
  const rows = queryDb(db)
    .select({
      id: practiceFreePieces.id,
      topic: practiceFreePieces.topic,
      brief: practiceFreePieces.brief,
      topicSource: practiceFreePieces.topic_source,
      charCount: sql<number>`length(${practiceFreePieces.draft})`,
      hasDraft: sql<number>`(${practiceFreePieces.draft} <> '')`,
      feedback: practiceFreePieces.feedback,
      createdAt: practiceFreePieces.created_at,
      updatedAt: practiceFreePieces.updated_at,
    })
    .from(practiceFreePieces)
    .orderBy(desc(practiceFreePieces.updated_at), asc(practiceFreePieces.id))
    .all();
  return rows.map((row) => ({
    id: row.id,
    topic: row.topic,
    brief: row.brief,
    topicSource: row.topicSource as PracticeTopicSource,
    charCount: row.charCount,
    hasDraft: row.hasDraft === 1,
    hasFeedback: parseFeedbackColumn(row.feedback) !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

/** 按 id 取自由练习详情（`GET /practice/free/:id`；含稿件与防御解析后的点评卡）；不存在返回 null */
export function getPracticePiece(db: Db, id: string): PracticePieceRow | null {
  const row = queryDb(db).select().from(practiceFreePieces).where(eq(practiceFreePieces.id, id)).get();
  return row === undefined ? null : toPieceRow(row);
}

/** 新建自由练习篇（`POST /practice/free`）：`draft` = 空串、`feedback` = NULL；`topic` / `brief` 缺省空串——空题目行正是「待出题」状态（由出题工具补写），`topic` / `topic_source` 一致性校验在写入侧（路由 schema）。 */
export function createPracticePiece(
  db: Db,
  input: { topicSource: PracticeTopicSource; topic?: string; brief?: string },
): PracticePieceRow {
  const now = nowIso();
  const row: PracticePieceRow = {
    id: generateId("pf-"),
    topic: input.topic ?? "",
    brief: input.brief ?? "",
    topic_source: input.topicSource,
    draft: "",
    feedback: null,
    created_at: now,
    updated_at: now,
  };
  queryDb(db)
    .insert(practiceFreePieces)
    .values({
      id: row.id,
      topic: row.topic,
      brief: row.brief,
      topic_source: row.topic_source,
      draft: row.draft,
      feedback: null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .run();
  return row;
}

/** 保存自由练习稿（`PUT /practice/free/:id`）——自由练习侧**唯一的用户写稿入口**：口径同仿写稿（整体覆盖、允许空串、后写覆盖），`topic` / `brief` / `feedback` 不动。 */
export function updatePracticePieceDraft(db: Db, id: string, draft: string): { updatedAt: string } | null {
  return writeWithVersionStamp(db, () => getPracticePiece(db, id), (_, updatedAt) => {
    queryDb(db)
      .update(practiceFreePieces)
      .set({ draft, updated_at: updatedAt })
      .where(eq(practiceFreePieces.id, id))
      .run();
  });
}

/** 写入题目与写作要求（`submit_practice_topic` 工具的**唯一**落库入口）——**只写 `topic` / `brief`**，`draft` / `feedback` 不动；`brief` 省略 = 不改（部分更新）。
 * 「题目非空 → 抛错拒写」的守卫在工具层（写入侧），本层只落库。 */
export function updatePracticePieceTopic(
  db: Db,
  id: string,
  patch: { topic: string; brief?: string },
): { updatedAt: string } | null {
  return writeWithVersionStamp(db, () => getPracticePiece(db, id), (existing, updatedAt) => {
    queryDb(db)
      .update(practiceFreePieces)
      .set({ topic: patch.topic, brief: patch.brief ?? existing.brief, updated_at: updatedAt })
      .where(eq(practiceFreePieces.id, id))
      .run();
  });
}

/** 写入自由练习点评卡（`submit_free_feedback` 工具的**唯一**落库入口）——**只写 `feedback`**，`topic` / `brief` / `draft` 不动；卡体形状校验同仿写（在写入侧）。 */
export function updatePracticePieceFeedback(
  db: Db,
  id: string,
  feedback: PracticeFeedback,
): { updatedAt: string } | null {
  return writeWithVersionStamp(db, () => getPracticePiece(db, id), (_, updatedAt) => {
    queryDb(db)
      .update(practiceFreePieces)
      .set({ feedback: JSON.stringify(feedback), updated_at: updatedAt })
      .where(eq(practiceFreePieces.id, id))
      .run();
  });
}

/**
 * 删除自由练习篇（`DELETE /practice/free/:id`）：物理删（不满意的 AI 出题 = 删掉重建，不做覆盖式换题）。
 * @returns 是否删掉了行（false = 篇不存在，路由层映射 404；重复删除仍返回 false 而不抛错）
 */
export function deletePracticePiece(db: Db, id: string): boolean {
  return queryDb(db).delete(practiceFreePieces).where(eq(practiceFreePieces.id, id)).run().changes > 0;
}

// ============ 风格说明素材包（practice_style_packs） ============

/** 取某作家的用户覆盖（`GET /practice/style-pack` 的 `customized` / `updatedAt` 与生效内容来源）。
 * **生效内容 = 覆盖 `??` shared 预置**（回退逻辑在调用侧）。无覆盖返回 null。 */
export function getStylePack(db: Db, authorId: string): PracticeStylePackRow | null {
  return queryDb(db).select().from(practiceStylePacks).where(eq(practiceStylePacks.author_id, authorId)).get() ?? null;
}

/**
 * 写入用户覆盖（`PUT /practice/style-pack`）：一作家一行，存在即覆盖，`updated_at` 推进。
 * @returns 写入后的行（存储形态）
 */
export function upsertStylePack(db: Db, authorId: string, content: string): PracticeStylePackRow {
  const updatedAt = nowIso();
  queryDb(db)
    .insert(practiceStylePacks)
    .values({ author_id: authorId, content, updated_at: updatedAt })
    .onConflictDoUpdate({
      target: practiceStylePacks.author_id,
      set: { content, updated_at: updatedAt },
    })
    .run();
  return { author_id: authorId, content, updated_at: updatedAt };
}

/**
 * 删除用户覆盖（`DELETE /practice/style-pack`）= **恢复预置**。
 * @returns 是否删掉了行（false = 本来就没有覆盖——幂等口径，路由层照常返回 200 与预置内容）
 */
export function deleteStylePack(db: Db, authorId: string): boolean {
  return queryDb(db).delete(practiceStylePacks).where(eq(practiceStylePacks.author_id, authorId)).run().changes > 0;
}