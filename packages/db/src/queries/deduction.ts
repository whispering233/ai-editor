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
import {
  parseJsonArrayColumn as parseJsonArray,
  parseJsonObjectColumn as parseJsonObject,
} from "./json-columns.js";
import { deductionDrafts, deductionRounds, deductionSessions } from "../tables.js";

export interface DeductionSessionRow {
  id: string;
  name: string;
  anchor: DeductionAnchor | null;
  created_at: string;
  updated_at: string;
}

export interface DeductionCandidateInput {
  label: string;
  chapters: Array<Omit<DeductionChapter, "ord">>;
}

export interface DeductionRoundRow {
  id: string;
  session_id: string;
  parent_candidate_id: string | null;
  params: DeductionParams | null;
  candidates: DeductionCandidate[];
  selected_candidate_id: string | null;
  created_at: string;
}

export interface DeductionDraftRow {
  id: string;
  name: string;
  anchor: DeductionAnchor | null;
  chapters: DeductionDraftChapter[];
  promoted_at: string | null;
  created_at: string;
  updated_at: string;
}

function toSessionRow(
  row: { anchor: string } & Omit<DeductionSessionRow, "anchor">,
): DeductionSessionRow {
  return { ...row, anchor: parseJsonObject<DeductionAnchor>(row.anchor) };
}

function toRoundRow(
  row: { params: string; candidates: string } & Omit<DeductionRoundRow, "params" | "candidates">,
): DeductionRoundRow {
  return {
    ...row,
    params: parseJsonObject<DeductionParams>(row.params),
    candidates: parseJsonArray<DeductionCandidate>(row.candidates),
  };
}

function toDraftRow(
  row: { anchor: string; chapters: string } & Omit<DeductionDraftRow, "anchor" | "chapters">,
): DeductionDraftRow {
  return {
    ...row,
    anchor: parseJsonObject<DeductionAnchor>(row.anchor),
    chapters: parseJsonArray<DeductionDraftChapter>(row.chapters),
  };
}

export function listDeductionSessions(db: Db): DeductionSessionRow[] {
  return queryDb(db)
    .select()
    .from(deductionSessions)
    .orderBy(desc(deductionSessions.updated_at), asc(deductionSessions.id))
    .all()
    .map(toSessionRow);
}

export function getDeductionSession(db: Db, id: string): DeductionSessionRow | null {
  const row = queryDb(db).select().from(deductionSessions).where(eq(deductionSessions.id, id)).get();
  return row === undefined ? null : toSessionRow(row);
}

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
      anchor: JSON.stringify(input.anchor),
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .run();
  return row;
}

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

export function deleteDeductionSession(db: Db, id: string): boolean {
  return withTransaction(db, () => {
    queryDb(db).delete(deductionRounds).where(eq(deductionRounds.session_id, id)).run();
    return queryDb(db).delete(deductionSessions).where(eq(deductionSessions.id, id)).run().changes > 0;
  });
}

export function listDeductionRounds(db: Db, sessionId: string): DeductionRoundRow[] {
  return queryDb(db)
    .select()
    .from(deductionRounds)
    .where(eq(deductionRounds.session_id, sessionId))
    .orderBy(asc(deductionRounds.created_at), sql`rowid asc`)
    .all()
    .map(toRoundRow);
}

export function insertDeductionRound(
  db: Db,
  input: {
    sessionId: string;
    parentCandidateId?: string | null;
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
      params: JSON.stringify(row.params),
      candidates: JSON.stringify(row.candidates),
      selected_candidate_id: row.selected_candidate_id,
      created_at: row.created_at,
    })
    .run();
  return row;
}

export function deleteDeductionRound(db: Db, roundId: string): boolean {
  return queryDb(db).delete(deductionRounds).where(eq(deductionRounds.id, roundId)).run().changes > 0;
}

export function setSelectedCandidate(db: Db, roundId: string, candidateId: string): boolean {
  return (
    queryDb(db)
      .update(deductionRounds)
      .set({ selected_candidate_id: candidateId })
      .where(eq(deductionRounds.id, roundId))
      .run().changes > 0
  );
}

export function listDeductionDrafts(db: Db): DeductionDraftRow[] {
  return queryDb(db)
    .select()
    .from(deductionDrafts)
    .orderBy(desc(deductionDrafts.updated_at), asc(deductionDrafts.id))
    .all()
    .map(toDraftRow);
}

export function getDeductionDraft(db: Db, id: string): DeductionDraftRow | null {
  const row = queryDb(db).select().from(deductionDrafts).where(eq(deductionDrafts.id, id)).get();
  return row === undefined ? null : toDraftRow(row);
}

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
      anchor: JSON.stringify(input.anchor),
      chapters: JSON.stringify(input.chapters),
      promoted_at: null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .run();
  return row;
}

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

export function deleteDeductionDraft(db: Db, id: string): boolean {
  return queryDb(db).delete(deductionDrafts).where(eq(deductionDrafts.id, id)).run().changes > 0;
}

export function markDeductionDraftPromoted(db: Db, draftId: string, at: string): boolean {
  return (
    queryDb(db)
      .update(deductionDrafts)
      .set({ promoted_at: at, updated_at: at })
      .where(and(eq(deductionDrafts.id, draftId), isNull(deductionDrafts.promoted_at)))
      .run().changes > 0
  );
}