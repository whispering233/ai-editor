// @whispering233/ai-editor-db 块文档读写（章正文 / 参考资料正文；表见 docs/db/10-db-novel.md 「document_records 块文档表」）：**库写入唯一入口 = 本模块**（禁止绕过直接写表），本包**不解析块结构**。
// `content` 是真相、`content_text` 是服务端派生投影；无 `deleted_at`——owner 软删时调用方不读（端点 404）、purge 时由调用方删行。时间由调用方传入（ISO 8601）。

import { and, eq, inArray, like } from "drizzle-orm";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { documentRecords } from "../tables.js";

/** owner 类型：章节点（`ch-*`）/ 参考资料实体（`ref-*`）——枚举值少且稳定，DDL 不加 CHECK */
export type DocumentOwnerKind = "chapter" | "reference";

/** document_records 行（列名与 DDL 同形；无 JSON 列，故无防御解析必要） */
export interface DocumentRow {
  owner_kind: DocumentOwnerKind;
  owner_id: string;
  content: string;
  content_text: string;
  created_at: string;
  updated_at: string;
}

/** upsert 入参：content 为块数组 JSON 字符串、contentText 为服务端已派生好的投影、now 为本次写入时间 */
export interface UpsertDocumentInput {
  ownerKind: DocumentOwnerKind;
  ownerId: string;
  content: string;
  contentText: string;
  now: string;
}

/** 行 → DocumentRow（列名直映射；表无 JSON 列，无需坏行防御） */
function rowToDocumentRow(row: Record<string, unknown>): DocumentRow {
  return {
    owner_kind: row.owner_kind as DocumentOwnerKind,
    owner_id: row.owner_id as string,
    content: row.content as string,
    content_text: row.content_text as string,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  };
}

/**
 * 取某 owner 的块文档（章正文 / 参考资料正文）。
 * @returns 行对象；从未写过返回 null（端点侧按空文档语义处理）
 */
export function getDocument(db: Db, ownerKind: DocumentOwnerKind, ownerId: string): DocumentRow | null {
  // SAFETY: 无投影 select() 返回 document_records 全部列，widen 成列名映射的记录类型是等价的
  const row = queryDb(db)
    .select()
    .from(documentRecords)
    .where(and(eq(documentRecords.owner_kind, ownerKind), eq(documentRecords.owner_id, ownerId)))
    .get() as unknown as Record<string, unknown> | undefined;
  return row === undefined ? null : rowToDocumentRow(row);
}

/** 写入块文档（首写插入 / 已有则整篇覆盖，见 docs/db/10-db-novel.md 「document_records 块文档表」）：`content_text` 由调用方派生后传入，**派生失败也要保存**（最坏退化为尽力抽取的文本）。 */
export function upsertDocument(db: Db, input: UpsertDocumentInput): { updatedAt: string } {
  queryDb(db)
    .insert(documentRecords)
    .values({
      owner_kind: input.ownerKind,
      owner_id: input.ownerId,
      content: input.content,
      content_text: input.contentText,
      created_at: input.now,
      updated_at: input.now,
    })
    .onConflictDoUpdate({
      target: [documentRecords.owner_kind, documentRecords.owner_id],
      set: { content: input.content, content_text: input.contentText, updated_at: input.now },
    })
    .run();
  return { updatedAt: input.now };
}

/**
 * 删某 owner 的块文档行（purge 级联：owner 被物理删时一并清行）。
 * @returns 实际删除行数（一 owner 至多 1 行；无行返回 0，幂等）
 */
export function deleteDocumentsByOwner(db: Db, ownerKind: DocumentOwnerKind, ownerId: string): number {
  return queryDb(db)
    .delete(documentRecords)
    .where(and(eq(documentRecords.owner_kind, ownerKind), eq(documentRecords.owner_id, ownerId)))
    .run().changes;
}

/** 正文全文检索（`search_manuscript` 下沉）：`content_text LIKE %query%`，**只回命中章的 owner_id**（正文按页另行取，命中的全书正文不必进内存）。
 * 无排序 / 无分页（阅读序在大纲树，不属 SQL 列）；`%` / `_` 不转义（与 `listEntities` 的 q 同口径，见 docs/api/170-api-search.md）。 */
export function searchChapterIds(db: Db, query: string): string[] {
  const rows = queryDb(db)
    .select({ ownerId: documentRecords.owner_id })
    .from(documentRecords)
    .where(and(eq(documentRecords.owner_kind, "chapter"), like(documentRecords.content_text, `%${query}%`)))
    .all();
  return rows.map((row) => row.ownerId);
}

/** 参考资料正文全文检索（`search_references` 的 `body` 分支）：`content_text LIKE %query%`，只回命中 id。口径同
 * `searchChapterIds`（通配符原样透传、无排序分页、不上 FTS5），差别只在 `owner_kind`；软删过滤由调用方与可见列表求交（见 tools `query/reference.ts`）。 */
export function searchReferenceIds(db: Db, query: string): string[] {
  const rows = queryDb(db)
    .select({ ownerId: documentRecords.owner_id })
    .from(documentRecords)
    .where(and(eq(documentRecords.owner_kind, "reference"), like(documentRecords.content_text, `%${query}%`)))
    .all();
  return rows.map((row) => row.ownerId);
}

/** 批量取多个 owner 的 `content_text` 投影（**一次** `IN` 查询 + **只取投影列**）：列表摘要与字数用，**不得**读 `content` 块 JSON 全文；无行的 owner 不出现在 Map。 */
export function getDocumentTexts(
  db: Db,
  ownerKind: DocumentOwnerKind,
  ownerIds: readonly string[],
): Map<string, string> {
  if (ownerIds.length === 0) return new Map();
  const rows = queryDb(db)
    .select({ ownerId: documentRecords.owner_id, contentText: documentRecords.content_text })
    .from(documentRecords)
    .where(and(eq(documentRecords.owner_kind, ownerKind), inArray(documentRecords.owner_id, [...ownerIds])))
    .all();
  return new Map(rows.map((row) => [row.ownerId, row.contentText]));
}

/** 批量取某 owner 类型的**全部** `content_text`（文本分析用：不按 id 列表取，避开千级 `IN`）：**不按软删过滤**——本表无 `deleted_at`，已软删章的行仍在表里，调用方负责与「未软删章 id 集合」取交（`chapters` / `chars` 口径单源 = docs/design/80-text-analysis.md「章数口径」）。 */
export function listDocumentTexts(
  db: Db,
  ownerKind: DocumentOwnerKind,
): Array<{ ownerId: string; contentText: string }> {
  return queryDb(db)
    .select({ ownerId: documentRecords.owner_id, contentText: documentRecords.content_text })
    .from(documentRecords)
    .where(eq(documentRecords.owner_kind, ownerKind))
    .all();
}

/** 批量取多个 owner 的 `content_text` 长度（供 `GET /outline?with_metadata=true` 的章 `metadata.textLength`）。
 * 长度口径 = JS 字符串长度，与章正文端点 `charCount` 同源；同 `getDocumentTexts` 一次查询取投影。 */
export function getDocumentTextLengths(
  db: Db,
  ownerKind: DocumentOwnerKind,
  ownerIds: readonly string[],
): Map<string, number> {
  return new Map([...getDocumentTexts(db, ownerKind, ownerIds)].map(([ownerId, text]) => [ownerId, text.length]));
}

/** 批量取多个 owner 的 `updated_at`（供 `GET /outline?with_metadata=true` 的章 `metadata.documentUpdatedAt`）。
 * 一次查询，**不读 content / content_text**；无行不出现（调用方按「字段缺省」处理）。 */
export function getDocumentUpdatedAts(
  db: Db,
  ownerKind: DocumentOwnerKind,
  ownerIds: readonly string[],
): Map<string, string> {
  if (ownerIds.length === 0) return new Map();
  const rows = queryDb(db)
    .select({ ownerId: documentRecords.owner_id, updatedAt: documentRecords.updated_at })
    .from(documentRecords)
    .where(and(eq(documentRecords.owner_kind, ownerKind), inArray(documentRecords.owner_id, [...ownerIds])))
    .all();
  return new Map(rows.map((row) => [row.ownerId, row.updatedAt]));
}
