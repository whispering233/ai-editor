// @whispering233/ai-editor-db 剧情推演读写（deduction_sessions / deduction_rounds /
// deduction_drafts，2026-11）
//
// 推演 = 小说工作区专属的沙盒（一位作者的对照工作台）：**库写入唯一入口 = 本模块**（禁止绕过直接写表）。
// 语义与不变式见 `docs/db/30-db-deduction.md`「剧情推演三表」、设计见 `docs/design/70-deduction.md`、
// 端点契约见 `docs/api/140-api-deduction.md`。
//
// 口径（与文档逐条对应）：
// - **物理删**：推演不进回收站（它不是创作数据，是沙盒；无 deleted_at）；删除幂等
//   （不存在 → null / false，不抛错）；删会话连同该会话的轮次（同一事务），**不级联删 draft**
// - **无外键、无索引**：跨表引用（`session_id` / `parent_candidate_id` / `selected_candidate_id` /
//   `anchor` 里的章 id）的存在性由写入侧守卫；一次推演几十轮、列表全扫
// - **候选不可变**：`candidates` 落库后无更新入口（三条必须同刻同构才能对照）；要改一个字走 draft
// - **id 前缀**：会话 `dd-` / 轮次 `dr-` / 候选 `dc-`（本层按数组序生成，同时归一 `ord`）；
//   draft 的生成章 `ch-*` 与大纲节点同一 id 空间，**由创建方（路由层）生成后传入**——本层只存不生成
// - **`session.updated_at` 只随改名推进**：轮次写入不碰 sessions 表（结构性边界 =
//   docs/db/30-db-deduction.md「三表共同约束」，AI 的工具面不得写会话行）
// - **JSON 列防御解析**：`anchor` / `params` / `candidates` / `chapters` 一律 text 模式
//   （禁 drizzle `mode:'json'`），坏值降级——对象列 → `null`、数组列 → `[]`（同 `delta.ts`
//   parseChanges 先例），单条坏行不打挂读取
//
// 返回值形态沿用 db 包既有口径：**存储形态行（snake_case）**——camelCase 映射与端点投影在路由层，
// 本层不派生（同 practice 详情口径）。

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type {
  DeductionAnchor,
  DeductionCandidate,
  DeductionChapter,
  DeductionDraftChapter,
  DeductionParams,
} from "@whispering233/ai-editor-shared";
import { generateId } from "@whispering233/ai-editor-shared";
import { withTransaction, type Db } from "../connection.js";
import { nowIso } from "../storage/atomic.js";
import { queryDb } from "../query-db.js";
import { deductionDrafts, deductionRounds, deductionSessions } from "../tables.js";

/** deduction_sessions 行（存储形态；`anchor` 已防御解析，坏值 → null） */
export interface DeductionSessionRow {
  id: string; // 'dd-*'
  name: string;
  anchor: DeductionAnchor | null;
  created_at: string;
  updated_at: string; // 只随改名推进
}

/**
 * 候选入参：**模型给的内容**（`id` / `ord` 由本层生成——设计上模型不得提供，
 * 见 `70-deduction.md` §4「模型不得提供 id / 序号」）。
 */
export interface DeductionCandidateInput {
  label: string;
  chapters: Array<Omit<DeductionChapter, "ord">>;
}

/** deduction_rounds 行（存储形态；`params` 坏值 → null、`candidates` 坏值 → []） */
export interface DeductionRoundRow {
  id: string; // 'dr-*'
  session_id: string;
  parent_candidate_id: string | null; // null = 根轮
  params: DeductionParams | null;
  candidates: DeductionCandidate[];
  selected_candidate_id: string | null;
  created_at: string;
}

/** deduction_drafts 行（存储形态；`anchor` 坏值 → null、`chapters` 坏值 → []） */
export interface DeductionDraftRow {
  id: string; // 'df-*'
  name: string;
  anchor: DeductionAnchor | null;
  chapters: DeductionDraftChapter[];
  promoted_at: string | null; // 非 null = 已提升（只读）
  created_at: string;
  updated_at: string;
}

/**
 * JSON 对象列防御解析：非法 JSON / 非对象（含数组 / JSON `null`）→ `null`。
 * 坏值不静默写回（正常写入路径只序列化合法对象，坏行只可能来自外部改库）。
 */
function parseJsonObject<T>(value: unknown): T | null {
  if (typeof value !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

/** JSON 数组列防御解析：非法 JSON / 非数组 → `[]`（同 `queries/delta.ts` parseChanges 先例） */
function parseJsonArray<T>(value: unknown): T[] {
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

/** 行映射：列名直映射（同 DDL）+ `anchor` 防御解析 */
function toSessionRow(
  row: { anchor: string } & Omit<DeductionSessionRow, "anchor">,
): DeductionSessionRow {
  return { ...row, anchor: parseJsonObject<DeductionAnchor>(row.anchor) };
}

/** 行映射：列名直映射（同 DDL）+ `params` / `candidates` 防御解析 */
function toRoundRow(
  row: { params: string; candidates: string } & Omit<DeductionRoundRow, "params" | "candidates">,
): DeductionRoundRow {
  return {
    ...row,
    params: parseJsonObject<DeductionParams>(row.params),
    candidates: parseJsonArray<DeductionCandidate>(row.candidates),
  };
}

/** 行映射：列名直映射（同 DDL）+ `anchor` / `chapters` 防御解析 */
function toDraftRow(
  row: { anchor: string; chapters: string } & Omit<DeductionDraftRow, "anchor" | "chapters">,
): DeductionDraftRow {
  return {
    ...row,
    anchor: parseJsonObject<DeductionAnchor>(row.anchor),
    chapters: parseJsonArray<DeductionDraftChapter>(row.chapters),
  };
}

// ============ 推演会话（deduction_sessions） ============

/**
 * 全部推演列表（`GET /deduction/sessions`）：按 `updated_at` 倒序（同值用 id 升序作稳定次序），
 * 与 UI 的推演 rail 排序同一口径。`roundCount` 不在此派生（路由层按需读轮次）。
 */
export function listDeductionSessions(db: Db): DeductionSessionRow[] {
  return queryDb(db)
    .select()
    .from(deductionSessions)
    .orderBy(desc(deductionSessions.updated_at), asc(deductionSessions.id))
    .all()
    .map(toSessionRow);
}

/** 按 id 取推演（`GET /deduction/sessions/:id`；`anchor` 已防御解析）；不存在返回 null */
export function getDeductionSession(db: Db, id: string): DeductionSessionRow | null {
  const row = queryDb(db).select().from(deductionSessions).where(eq(deductionSessions.id, id)).get();
  return row === undefined ? null : toSessionRow(row);
}

/**
 * 新建推演（`POST /deduction/sessions`）：id = `dd-` + nanoid、`created_at = updated_at = 写入时刻`、
 * 轮次为空。**起点一旦落库不可改**（改起点等于换一棵树）——本模块不提供改 `anchor` 的入口；
 * `anchor` 里的 id 存在性校验在写入侧（路由层）。
 * @returns 新行（存储形态）
 */
export function createDeductionSession(
  db: Db,
  input: { name: string; anchor: DeductionAnchor },
): DeductionSessionRow {
  const now = nowIso();
  const row: DeductionSessionRow = {
    id: generateId("dd-"),
    name: input.name,
    anchor: input.anchor,
    created_at: now,
    updated_at: now,
  };
  queryDb(db)
    .insert(deductionSessions)
    .values({
      id: row.id,
      name: row.name,
      anchor: JSON.stringify(input.anchor), // text 模式：写入序列化字符串
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .run();
  return row;
}

/**
 * 改名（`PATCH /deduction/sessions/:id`）——会话行**唯一**的可写列，推进 `updated_at`
 * （列表排序与 rail 都是 `updated_at` 倒序）。存在性检查在事务内先做。
 * @returns `{ updatedAt }`（版本戳）；会话不存在返回 null（路由层映射 404）
 */
export function renameDeductionSession(db: Db, id: string, name: string): { updatedAt: string } | null {
  return withTransaction(db, () => {
    const existing = getDeductionSession(db, id);
    if (existing === null) return null;
    const updatedAt = nowIso();
    queryDb(db)
      .update(deductionSessions)
      .set({ name, updated_at: updatedAt })
      .where(eq(deductionSessions.id, id))
      .run();
    return { updatedAt };
  });
}

/**
 * 删除推演（`DELETE /deduction/sessions/:id`）：**物理删**，并在同一事务里删掉该会话的全部轮次
 * （轮次无独立寿命——会话没了它们就是孤儿）。**不级联删 draft**：draft 创建即与树脱钩，
 * 只会在读取时如实呈现「锚点破损」。
 * @returns 是否删掉了会话行（false = 不存在，幂等）
 */
export function deleteDeductionSession(db: Db, id: string): boolean {
  return withTransaction(db, () => {
    queryDb(db).delete(deductionRounds).where(eq(deductionRounds.session_id, id)).run();
    return queryDb(db).delete(deductionSessions).where(eq(deductionSessions.id, id)).run().changes > 0;
  });
}

// ============ 轮次（deduction_rounds） ============

/**
 * 某推演的全部轮次（`GET /deduction/sessions/:id` 的 `rounds`）：按 `created_at` 升序
 * （树由 `parent_candidate_id` 在内存里重建，故顺序只求稳定）——同毫秒写入按插入序（`rowid`）兜底。
 */
export function listDeductionRounds(db: Db, sessionId: string): DeductionRoundRow[] {
  return queryDb(db)
    .select()
    .from(deductionRounds)
    .where(eq(deductionRounds.session_id, sessionId))
    .orderBy(asc(deductionRounds.created_at), sql`rowid asc`)
    .all()
    .map(toRoundRow);
}

/**
 * 追加一轮（`submit_deduction_round` 工具的唯一落库入口）：id = `dr-` + nanoid，
 * 候选 id = `dc-` + nanoid 且 `ord` 按数组序归一（0-based、章内 `ord` 同理）——**模型不提供这两个值**。
 * 候选数与章数上界校验在工具侧（写入侧），本层只落库（同 practice：库层不校验业务形状）。
 * 重跑「替换旧轮」= 调用方用 `withTransaction` 包住 `deleteDeductionRound` + 本函数（同一事务）。
 * @returns 新行（存储形态，含本次生成的候选 id / ord——工具的 `details` 直接用这份）
 */
export function insertDeductionRound(
  db: Db,
  input: {
    sessionId: string;
    parentCandidateId?: string | null; // 省略 / null = 根轮
    params: DeductionParams;
    candidates: DeductionCandidateInput[];
  },
): DeductionRoundRow {
  const candidates: DeductionCandidate[] = input.candidates.map((candidate, ord) => ({
    id: generateId("dc-"),
    ord,
    label: candidate.label,
    chapters: candidate.chapters.map((chapter, chapterOrd) => ({ ord: chapterOrd, ...chapter })),
  }));
  const row: DeductionRoundRow = {
    id: generateId("dr-"),
    session_id: input.sessionId,
    parent_candidate_id: input.parentCandidateId ?? null,
    params: input.params,
    candidates,
    selected_candidate_id: null,
    created_at: nowIso(),
  };
  queryDb(db)
    .insert(deductionRounds)
    .values({
      id: row.id,
      session_id: row.session_id,
      parent_candidate_id: row.parent_candidate_id,
      params: JSON.stringify(row.params), // text 模式
      candidates: JSON.stringify(row.candidates),
      selected_candidate_id: row.selected_candidate_id,
      created_at: row.created_at,
    })
    .run();
  return row;
}

/**
 * 删除一轮（重跑「替换本轮」的一半）：物理删。
 * **「叶子轮」守卫不在这里**——它属于写入侧（工具 / 路由：旧轮必须无下游 `parent_candidate_id`），
 * 本层只负责删。
 * @returns 是否删掉了行（false = 不存在，幂等）
 */
export function deleteDeductionRound(db: Db, roundId: string): boolean {
  return queryDb(db).delete(deductionRounds).where(eq(deductionRounds.id, roundId)).run().changes > 0;
}

/**
 * 记录「本轮的当前选中」（`POST /deduction/sessions/:id/select`）：只保留最后一次（同轮多次选中即覆盖）。
 * **「必须属本推演 + 末轮」守卫在写入侧**（路由层先读轮次再判），本层只落库。
 * @returns 是否命中了行（false = 轮次不存在，路由层映射 404）
 */
export function setSelectedCandidate(db: Db, roundId: string, candidateId: string): boolean {
  return (
    queryDb(db)
      .update(deductionRounds)
      .set({ selected_candidate_id: candidateId })
      .where(eq(deductionRounds.id, roundId))
      .run().changes > 0
  );
}

// ============ 副大纲（deduction_drafts） ============

/** 全部副大纲列表（`GET /deduction/drafts`）：按 `updated_at` 倒序（同值用 id 升序作稳定次序） */
export function listDeductionDrafts(db: Db): DeductionDraftRow[] {
  return queryDb(db)
    .select()
    .from(deductionDrafts)
    .orderBy(desc(deductionDrafts.updated_at), asc(deductionDrafts.id))
    .all()
    .map(toDraftRow);
}

/** 按 id 取副大纲（`GET /deduction/drafts/:id`；`chapters` 已防御解析）；不存在返回 null */
export function getDeductionDraft(db: Db, id: string): DeductionDraftRow | null {
  const row = queryDb(db).select().from(deductionDrafts).where(eq(deductionDrafts.id, id)).get();
  return row === undefined ? null : toDraftRow(row);
}

/**
 * 新建副大纲（`POST /deduction/drafts`）：id = `df-` + nanoid、`promoted_at` = NULL、
 * `created_at = updated_at = 写入时刻`。`anchor` 与 `chapters` 的组装（锚点拷贝、章 id 分配、
 * 路径拼接）在写入侧——本层只落库，**不生成 `ch-*` id**（章 id 出生即最终，必须由唯一一处决定）。
 * @returns 新行（存储形态）
 */
export function createDeductionDraft(
  db: Db,
  input: { name: string; anchor: DeductionAnchor; chapters: DeductionDraftChapter[] },
): DeductionDraftRow {
  const now = nowIso();
  const row: DeductionDraftRow = {
    id: generateId("df-"),
    name: input.name,
    anchor: input.anchor,
    chapters: input.chapters,
    promoted_at: null,
    created_at: now,
    updated_at: now,
  };
  queryDb(db)
    .insert(deductionDrafts)
    .values({
      id: row.id,
      name: row.name,
      anchor: JSON.stringify(input.anchor), // text 模式
      chapters: JSON.stringify(input.chapters),
      promoted_at: null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .run();
  return row;
}

/**
 * 保存副大纲（`PATCH /deduction/drafts/:id`）——`name` / `chapters` 两列，推进 `updated_at`。
 *
 * 口径：
 * - `name` 省略 = 不改（部分更新，同 practice 的 `brief` 口径）
 * - `chapters` 省略 = 不改；**给出即整体替换**——「部分合并 + 缺省章 = 删除」的合并在写入侧算好
 *   （路由层手上有详情行，且要在同一处判「未知章 id → 400」）
 * - **已提升的 draft 只读**：`promoted_at` 非空时拒绝写入（结构化守卫，在 SQL 条件里，
 *   不靠调用方记得先判）——否则改了生成章会与 `outline.json` 里同 id 的副本静默分叉
 * @returns `{ updatedAt }`（版本戳）；草稿不存在**或已提升**返回 null（两者区分在路由层：先读草稿）
 */
export function updateDeductionDraft(
  db: Db,
  id: string,
  patch: { name?: string; chapters?: DeductionDraftChapter[] },
): { updatedAt: string } | null {
  return withTransaction(db, () => {
    const existing = getDeductionDraft(db, id);
    if (existing === null) return null;
    const updatedAt = nowIso();
    const columns: { name: string; updated_at: string; chapters?: string } = {
      name: patch.name ?? existing.name,
      updated_at: updatedAt,
    };
    if (patch.chapters !== undefined) columns.chapters = JSON.stringify(patch.chapters);
    const changed = queryDb(db)
      .update(deductionDrafts)
      .set(columns)
      .where(and(eq(deductionDrafts.id, id), isNull(deductionDrafts.promoted_at)))
      .run().changes;
    return changed > 0 ? { updatedAt } : null;
  });
}

/**
 * 删除副大纲（`DELETE /deduction/drafts/:id`）：物理删。**下游 draft 不级联删**——它们的 `anchor`
 * 会变成破损，读取时如实呈现、提升时报错（`DEDUCTION_ANCHOR_BROKEN`）。
 * @returns 是否删掉了行（false = 不存在，幂等）
 */
export function deleteDeductionDraft(db: Db, id: string): boolean {
  return queryDb(db).delete(deductionDrafts).where(eq(deductionDrafts.id, id)).run().changes > 0;
}

/**
 * 标记已提升（`POST /deduction/drafts/:id/promote` 的第二步，**必须在 `outline.json` 原子写之后**）：
 * 置 `promoted_at` 并推进 `updated_at`。
 *
 * **写入条件带 `promoted_at IS NULL`**：提升的幂等判据就是这一列（重试 / 重复点击不得改写第一次的落地时刻）。
 * @param at 提升时刻（由调用方给——跨存储顺序只在这里落一个时间点）
 * @returns 是否真的置上了（false = 草稿不存在或已提升；两者区分在路由层）
 */
export function markDeductionDraftPromoted(db: Db, draftId: string, at: string): boolean {
  return (
    queryDb(db)
      .update(deductionDrafts)
      .set({ promoted_at: at, updated_at: at })
      .where(and(eq(deductionDrafts.id, draftId), isNull(deductionDrafts.promoted_at)))
      .run().changes > 0
  );
}