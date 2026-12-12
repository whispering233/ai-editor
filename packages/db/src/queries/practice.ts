import { asc, desc, eq, sql } from "drizzle-orm";
import { generateId } from "@whispering233/ai-editor-shared";
import { withTransaction, type Db } from "../connection.js";
import { nowIso } from "../storage/atomic.js";
import { queryDb } from "../query-db.js";
import { parseJsonObjectColumn } from "./json-columns.js";
import { practiceFreePieces, practiceSamples, practiceStylePacks } from "../tables.js";

export type PracticeTopicSource = "user" | "ai";

export type PracticeFeedback = Record<string, unknown>;

export interface PracticeSampleRow {
  id: string;
  work_id: string | null;
  excerpt_label: string;
  text: string;
  draft: string;
  feedback: PracticeFeedback | null;
  created_at: string;
  updated_at: string;
}

export interface PracticePieceRow {
  id: string;
  topic: string;
  brief: string;
  topic_source: PracticeTopicSource;
  draft: string;
  feedback: PracticeFeedback | null;
  created_at: string;
  updated_at: string;
}

export interface PracticeStylePackRow {
  author_id: string;
  content: string;
  updated_at: string;
}

export interface PracticeSampleSummary {
  id: string;
  workId: string | null;
  excerptLabel: string;
  charCount: number;
  hasDraft: boolean;
  hasFeedback: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PracticePieceSummary {
  id: string;
  topic: string;
  brief: string;
  topicSource: PracticeTopicSource;
  charCount: number;
  hasDraft: boolean;
  hasFeedback: boolean;
  createdAt: string;
  updatedAt: string;
}

const parseFeedbackColumn = (value: unknown): PracticeFeedback | null =>
  parseJsonObjectColumn<PracticeFeedback>(value);

function toSampleRow(row: { feedback: string | null } & Omit<PracticeSampleRow, "feedback">): PracticeSampleRow {
  return { ...row, feedback: parseFeedbackColumn(row.feedback) };
}

function toPieceRow(
  row: { topic_source: string; feedback: string | null } & Omit<PracticePieceRow, "topic_source" | "feedback">,
): PracticePieceRow {
  return { ...row, topic_source: row.topic_source as PracticeTopicSource, feedback: parseFeedbackColumn(row.feedback) };
}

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

export function getPracticeSample(db: Db, id: string): PracticeSampleRow | null {
  const row = queryDb(db).select().from(practiceSamples).where(eq(practiceSamples.id, id)).get();
  return row === undefined ? null : toSampleRow(row);
}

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

export function updatePracticeSampleDraft(db: Db, id: string, draft: string): { updatedAt: string } | null {
  return writeWithVersionStamp(db, () => getPracticeSample(db, id), (_, updatedAt) => {
    queryDb(db)
      .update(practiceSamples)
      .set({ draft, updated_at: updatedAt })
      .where(eq(practiceSamples.id, id))
      .run();
  });
}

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

export function deletePracticeSample(db: Db, id: string): boolean {
  return queryDb(db).delete(practiceSamples).where(eq(practiceSamples.id, id)).run().changes > 0;
}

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

export function getPracticePiece(db: Db, id: string): PracticePieceRow | null {
  const row = queryDb(db).select().from(practiceFreePieces).where(eq(practiceFreePieces.id, id)).get();
  return row === undefined ? null : toPieceRow(row);
}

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

export function updatePracticePieceDraft(db: Db, id: string, draft: string): { updatedAt: string } | null {
  return writeWithVersionStamp(db, () => getPracticePiece(db, id), (_, updatedAt) => {
    queryDb(db)
      .update(practiceFreePieces)
      .set({ draft, updated_at: updatedAt })
      .where(eq(practiceFreePieces.id, id))
      .run();
  });
}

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

export function deletePracticePiece(db: Db, id: string): boolean {
  return queryDb(db).delete(practiceFreePieces).where(eq(practiceFreePieces.id, id)).run().changes > 0;
}

export function getStylePack(db: Db, authorId: string): PracticeStylePackRow | null {
  return queryDb(db).select().from(practiceStylePacks).where(eq(practiceStylePacks.author_id, authorId)).get() ?? null;
}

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

export function deleteStylePack(db: Db, authorId: string): boolean {
  return queryDb(db).delete(practiceStylePacks).where(eq(practiceStylePacks.author_id, authorId)).run().changes > 0;
}