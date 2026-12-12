import { and, eq, inArray, like } from "drizzle-orm";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { documentRecords } from "../tables.js";

export type DocumentOwnerKind = "chapter" | "reference";

export interface DocumentRow {
  owner_kind: DocumentOwnerKind;
  owner_id: string;
  content: string;
  content_text: string;
  created_at: string;
  updated_at: string;
}

export interface UpsertDocumentInput {
  ownerKind: DocumentOwnerKind;
  ownerId: string;
  content: string;
  contentText: string;
  now: string;
}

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

export function getDocument(db: Db, ownerKind: DocumentOwnerKind, ownerId: string): DocumentRow | null {
  // SAFETY: 无投影 select() 返回 document_records 全部列，widen 成列名映射的记录类型是等价的
  const row = queryDb(db)
    .select()
    .from(documentRecords)
    .where(and(eq(documentRecords.owner_kind, ownerKind), eq(documentRecords.owner_id, ownerId)))
    .get() as unknown as Record<string, unknown> | undefined;
  return row === undefined ? null : rowToDocumentRow(row);
}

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

export function deleteDocumentsByOwner(db: Db, ownerKind: DocumentOwnerKind, ownerId: string): number {
  return queryDb(db)
    .delete(documentRecords)
    .where(and(eq(documentRecords.owner_kind, ownerKind), eq(documentRecords.owner_id, ownerId)))
    .run().changes;
}

export function searchChapterIds(db: Db, query: string): string[] {
  const rows = queryDb(db)
    .select({ ownerId: documentRecords.owner_id })
    .from(documentRecords)
    .where(and(eq(documentRecords.owner_kind, "chapter"), like(documentRecords.content_text, `%${query}%`)))
    .all();
  return rows.map((row) => row.ownerId);
}

export function searchReferenceIds(db: Db, query: string): string[] {
  const rows = queryDb(db)
    .select({ ownerId: documentRecords.owner_id })
    .from(documentRecords)
    .where(and(eq(documentRecords.owner_kind, "reference"), like(documentRecords.content_text, `%${query}%`)))
    .all();
  return rows.map((row) => row.ownerId);
}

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

export function getDocumentTextLengths(
  db: Db,
  ownerKind: DocumentOwnerKind,
  ownerIds: readonly string[],
): Map<string, number> {
  return new Map([...getDocumentTexts(db, ownerKind, ownerIds)].map(([ownerId, text]) => [ownerId, text.length]));
}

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
