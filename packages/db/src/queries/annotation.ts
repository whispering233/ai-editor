// @whispering233/ai-editor-db 段落批注读写（annotation_records，2026-12）
//
// 语义与不变式见 `docs/design/95-annotations.md`、表结构见 `docs/db/10-db-novel.md`「annotation_records」：
// - 锚点唯一依据 = `quote`（AI 引用的原句）；**不存位置**——位置由客户端按当前文档现算
// - `author` v1 只有 `ai`；`status` 三态单源 = shared `ANNOTATION_STATUSES`；`kind` 单源 = `ANNOTATION_KINDS`
//   （`general` = 旧数据 / 异常兜底：读侧未知值统一回落 general，坏数据不得打挂列表）
// - 无软删：生命周期跟随章（软删期间不可见、purge 时物理删，同 document_records）
// - 排序在 JS 里做（单章量级 = 每轮上限 × 重审次数）：`open` 优先（`created_at` 升序）→
//   其余按 `updated_at` 降序 → 同档 `id` 码元升序（**不用 localeCompare**，平台无关）
//
// 时间约定：ISO 8601 由调用方传入（`now`），模块内不生成时间。

import { eq } from "drizzle-orm";
import { ANNOTATION_KINDS, ANNOTATION_STATUSES, generateId, type AnnotationKind, type AnnotationStatus } from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { annotationRecords } from "../tables.js";

/** annotation_records 行（列名与 DDL 同形；无 JSON 列，故无防御解析必要） */
export interface AnnotationRow {
  id: string;
  chapter_id: string;
  quote: string;
  body: string;
  author: string;
  status: AnnotationStatus;
  created_at: string;
  updated_at: string;
  /** 意见类型（缺省 / 坏值 → general；工具枚举不含 general） */
  kind: AnnotationKind;
}

/** 新建入参（id 与时间由调用方或本模块生成，见 insertAnnotation） */
export interface InsertAnnotationInput {
  chapterId: string;
  quote: string;
  body: string;
  /** v1 恒 'ai'（作者写批注未排期） */
  author?: string;
  /** 意见类型；缺省 general（T02 起工具必传） */
  kind?: AnnotationKind;
  now: string;
}

/** 行 → AnnotationRow（列名直映射；`status` 收窄为联合，未知值按 `open` 兜底——坏数据不得打挂列表） */
function rowToAnnotation(row: Record<string, unknown>): AnnotationRow {
  const raw = row.status;
  const status = ANNOTATION_STATUSES.includes(raw as AnnotationStatus)
    ? (raw as AnnotationStatus)
    : "open";
  const rawKind = row.kind;
  const kind = ANNOTATION_KINDS.includes(rawKind as AnnotationKind) ? (rawKind as AnnotationKind) : "general";
  return {
    id: row.id as string,
    chapter_id: row.chapter_id as string,
    quote: row.quote as string,
    body: row.body as string,
    author: row.author as string,
    status,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    kind,
  };
}

/**
 * 列表排序（纯函数，导出供单测直测）：
 * `open` 优先（`created_at` 升序——同一轮审稿按提交序）→ `resolved` / `dismissed`（`updated_at` 降序——
 * 最近处理的在前）→ 同档 `id` 码元升序（稳定，不依赖 ICU）。
 */
export function compareAnnotations(a: AnnotationRow, b: AnnotationRow): number {
  const aOpen = a.status === "open" ? 0 : 1;
  const bOpen = b.status === "open" ? 0 : 1;
  if (aOpen !== bOpen) return aOpen - bOpen;
  if (aOpen === 0) {
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  } else if (a.updated_at !== b.updated_at) {
    return a.updated_at > b.updated_at ? -1 : 1;
  }
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** 列出某章的批注（排序见 compareAnnotations）；调用方负责章可见性判定 */
export function listAnnotationsByChapter(db: Db, chapterId: string): AnnotationRow[] {
  const rows = queryDb(db)
    .select()
    .from(annotationRecords)
    .where(eq(annotationRecords.chapter_id, chapterId))
    .all();
  return rows.map((r) => rowToAnnotation(r as Record<string, unknown>)).sort(compareAnnotations);
}

/** 按 id 取一条（端点判可见性前要先知道它挂哪一章）；不存在 → null */
export function findAnnotationById(db: Db, id: string): AnnotationRow | null {
  const rows = queryDb(db).select().from(annotationRecords).where(eq(annotationRecords.id, id)).all();
  const row = rows[0];
  return row === undefined ? null : rowToAnnotation(row as Record<string, unknown>);
}

/** 同章同 `quote` 且仍为 `open` 的批注（写入侧去重：重审同一章是常态，不重复堆条目） */
export function findOpenAnnotationByQuote(
  db: Db,
  chapterId: string,
  quote: string,
): AnnotationRow | null {
  const rows = queryDb(db)
    .select()
    .from(annotationRecords)
    .where(eq(annotationRecords.chapter_id, chapterId))
    .all();
  const hit = rows
    .map((r) => rowToAnnotation(r as Record<string, unknown>))
    .find((r) => r.status === "open" && r.quote === quote);
  return hit ?? null;
}

/** 新建一条（id = `ann-` + nanoid；status 恒 `open`、`created_at = updated_at = now`） */
export function insertAnnotation(db: Db, input: InsertAnnotationInput): AnnotationRow {
  const row: AnnotationRow = {
    id: generateId("ann-"),
    chapter_id: input.chapterId,
    quote: input.quote,
    body: input.body,
    author: input.author ?? "ai",
    status: "open",
    created_at: input.now,
    updated_at: input.now,
    kind: input.kind ?? "general",
  };
  queryDb(db).insert(annotationRecords).values(row).run();
  return row;
}

/** 切换状态（三态可互相切换）；返回更新后的行，行不存在 → null。幂等：写同值也推进 `updated_at`。 */
export function updateAnnotationStatus(
  db: Db,
  id: string,
  status: AnnotationStatus,
  now: string,
): AnnotationRow | null {
  const existing = queryDb(db).select().from(annotationRecords).where(eq(annotationRecords.id, id)).all();
  const row = existing[0];
  if (row === undefined) return null;
  queryDb(db).update(annotationRecords).set({ status, updated_at: now }).where(eq(annotationRecords.id, id)).run();
  return rowToAnnotation({ ...(row as Record<string, unknown>), status, updated_at: now });
}

/** 物理删（orphan 清理 / 作者丢弃）；返回是否删掉了行 */
export function deleteAnnotationById(db: Db, id: string): boolean {
  const existing = queryDb(db).select().from(annotationRecords).where(eq(annotationRecords.id, id)).all();
  if (existing[0] === undefined) return false;
  queryDb(db).delete(annotationRecords).where(eq(annotationRecords.id, id)).run();
  return true;
}

/** 按章物理删（章 purge 时调用）；返回删除行数 */
export function deleteAnnotationsByChapter(db: Db, chapterId: string): number {
  const existing = queryDb(db)
    .select()
    .from(annotationRecords)
    .where(eq(annotationRecords.chapter_id, chapterId))
    .all();
  if (existing.length === 0) return 0;
  queryDb(db).delete(annotationRecords).where(eq(annotationRecords.chapter_id, chapterId)).run();
  return existing.length;
}
