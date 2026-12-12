import { eq } from "drizzle-orm";
import { ANNOTATION_KINDS, ANNOTATION_STATUSES, generateId, type AnnotationKind, type AnnotationStatus } from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { annotationRecords } from "../tables.js";

export interface AnnotationRow {
  id: string;
  chapter_id: string;
  quote: string;
  body: string;
  author: string;
  status: AnnotationStatus;
  created_at: string;
  updated_at: string;
  kind: AnnotationKind;
}

export interface InsertAnnotationInput {
  chapterId: string;
  quote: string;
  body: string;
  author?: string;
  kind?: AnnotationKind;
  now: string;
}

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

export function listAnnotationsByChapter(db: Db, chapterId: string): AnnotationRow[] {
  const rows = queryDb(db)
    .select()
    .from(annotationRecords)
    .where(eq(annotationRecords.chapter_id, chapterId))
    .all();
  return rows.map((r) => rowToAnnotation(r as Record<string, unknown>)).sort(compareAnnotations);
}

export function findAnnotationById(db: Db, id: string): AnnotationRow | null {
  const rows = queryDb(db).select().from(annotationRecords).where(eq(annotationRecords.id, id)).all();
  const row = rows[0];
  return row === undefined ? null : rowToAnnotation(row as Record<string, unknown>);
}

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

export function deleteAnnotationById(db: Db, id: string): boolean {
  const existing = queryDb(db).select().from(annotationRecords).where(eq(annotationRecords.id, id)).all();
  if (existing[0] === undefined) return false;
  queryDb(db).delete(annotationRecords).where(eq(annotationRecords.id, id)).run();
  return true;
}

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
