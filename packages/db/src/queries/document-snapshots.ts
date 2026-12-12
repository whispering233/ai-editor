import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import {
  CHAPTER_SNAPSHOT_MIN_INTERVAL_MS,
  MAX_SNAPSHOTS_PER_DOCUMENT,
  SNAPSHOT_BUDGET_MULTIPLIER,
  SNAPSHOT_DAILY_BUCKETS,
  SNAPSHOT_DAILY_BUCKET_MS,
  SNAPSHOT_RECENT_KEEP,
  SNAPSHOT_WEEKLY_BUCKETS,
  SNAPSHOT_WEEKLY_BUCKET_MS,
} from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { documentRecords, documentSnapshots } from "../tables.js";
import type { DocumentOwnerKind } from "./document.js";

export interface DocumentSnapshotRow {
  seq: number;
  owner_kind: DocumentOwnerKind;
  owner_id: string;
  content: string;
  char_count: number;
  created_at: string;
}

export interface DocumentSnapshotSummary {
  seq: number;
  createdAt: string;
  charCount: number;
}

export interface InsertSnapshotInput {
  ownerKind: DocumentOwnerKind;
  ownerId: string;
  content: string;
  charCount: number;
  now: string;
  force?: boolean;
}

function rowToSnapshot(row: Record<string, unknown>): DocumentSnapshotRow {
  return {
    seq: row.seq as number,
    owner_kind: row.owner_kind as DocumentOwnerKind,
    owner_id: row.owner_id as string,
    content: row.content as string,
    char_count: row.char_count as number,
    created_at: row.created_at as string,
  };
}

function latestSnapshot(db: Db, ownerKind: DocumentOwnerKind, ownerId: string): DocumentSnapshotRow | null {
  // SAFETY: 无投影 select() 返回该表全部列，widen 成列名映射的记录类型是等价的
  const row = queryDb(db)
    .select()
    .from(documentSnapshots)
    .where(and(eq(documentSnapshots.owner_kind, ownerKind), eq(documentSnapshots.owner_id, ownerId)))
    .orderBy(desc(documentSnapshots.seq))
    .limit(1)
    .get() as unknown as Record<string, unknown> | undefined;
  return row === undefined ? null : rowToSnapshot(row);
}

export function insertSnapshotIfDue(db: Db, input: InsertSnapshotInput): { inserted: boolean } {
  const latest = latestSnapshot(db, input.ownerKind, input.ownerId);
  if (latest !== null) {
    if (latest.content === input.content) return { inserted: false };
    const elapsed = Date.parse(input.now) - Date.parse(latest.created_at);
    if (input.force !== true && elapsed < CHAPTER_SNAPSHOT_MIN_INTERVAL_MS) return { inserted: false };
  }
  queryDb(db)
    .insert(documentSnapshots)
    .values({
      owner_kind: input.ownerKind,
      owner_id: input.ownerId,
      content: input.content,
      char_count: input.charCount,
      created_at: input.now,
    })
    .run();
  return { inserted: true };
}

function bookTextChars(db: Db): number {
  const row = queryDb(db)
    .select({ total: sql<number>`COALESCE(SUM(LENGTH(${documentRecords.content_text})), 0)` })
    .from(documentRecords)
    .where(eq(documentRecords.owner_kind, "chapter"))
    .get();
  return row?.total ?? 0;
}

const DAILY_WINDOW_MS = SNAPSHOT_DAILY_BUCKET_MS * SNAPSHOT_DAILY_BUCKETS;
const WEEKLY_WINDOW_MS = SNAPSHOT_WEEKLY_BUCKET_MS * SNAPSHOT_WEEKLY_BUCKETS;

interface RetentionRow {
  seq: number;
  createdAt: string;
}

function retentionKeeps(rows: readonly RetentionRow[], now: string): Set<number> {
  const keep = new Set<number>();
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) {
    for (const row of rows.slice(0, MAX_SNAPSHOTS_PER_DOCUMENT)) keep.add(row.seq);
    return keep;
  }

  const dailySeen = new Set<number>();
  const weeklySeen = new Set<number>();

  const markBucket = (row: RetentionRow): void => {
    const age = nowMs - Date.parse(row.createdAt);
    if (!Number.isFinite(age) || age < 0) {
      keep.add(row.seq);
      return;
    }
    if (age < DAILY_WINDOW_MS) {
      const bucket = Math.floor(age / SNAPSHOT_DAILY_BUCKET_MS);
      if (dailySeen.has(bucket)) return;
      dailySeen.add(bucket);
      keep.add(row.seq);
      return;
    }
    if (age < DAILY_WINDOW_MS + WEEKLY_WINDOW_MS) {
      const bucket = Math.floor((age - DAILY_WINDOW_MS) / SNAPSHOT_WEEKLY_BUCKET_MS);
      if (weeklySeen.has(bucket)) return;
      weeklySeen.add(bucket);
      keep.add(row.seq);
    }
  };

  for (const row of rows.slice(0, SNAPSHOT_RECENT_KEEP)) {
    keep.add(row.seq);
    const age = nowMs - Date.parse(row.createdAt);
    if (!Number.isFinite(age) || age < 0) continue;
    if (age < DAILY_WINDOW_MS) {
      dailySeen.add(Math.floor(age / SNAPSHOT_DAILY_BUCKET_MS));
    } else if (age < DAILY_WINDOW_MS + WEEKLY_WINDOW_MS) {
      weeklySeen.add(Math.floor((age - DAILY_WINDOW_MS) / SNAPSHOT_WEEKLY_BUCKET_MS));
    }
  }

  for (const row of rows.slice(SNAPSHOT_RECENT_KEEP)) {
    markBucket(row);
  }

  if (keep.size <= MAX_SNAPSHOTS_PER_DOCUMENT) return keep;
  const capped = new Set<number>();
  for (const row of rows) {
    if (!keep.has(row.seq)) continue;
    capped.add(row.seq);
    if (capped.size >= MAX_SNAPSHOTS_PER_DOCUMENT) break;
  }
  return capped;
}

export function trimSnapshots(
  db: Db,
  ownerKind: DocumentOwnerKind,
  ownerId: string,
  now: string,
): number {
  const rows = queryDb(db)
    .select({ seq: documentSnapshots.seq, createdAt: documentSnapshots.created_at })
    .from(documentSnapshots)
    .where(and(eq(documentSnapshots.owner_kind, ownerKind), eq(documentSnapshots.owner_id, ownerId)))
    .orderBy(desc(documentSnapshots.seq))
    .all();
  const keepSeqs = [...retentionKeeps(rows, now)];
  const trimmedPerDocument =
    keepSeqs.length === 0 || keepSeqs.length === rows.length
      ? 0
      : queryDb(db)
          .delete(documentSnapshots)
          .where(
            and(
              eq(documentSnapshots.owner_kind, ownerKind),
              eq(documentSnapshots.owner_id, ownerId),
              notInArray(documentSnapshots.seq, keepSeqs),
            ),
          )
          .run().changes;

  const budget = bookTextChars(db) * SNAPSHOT_BUDGET_MULTIPLIER;
  const trimmedGlobal = queryDb(db).run(sql`
    DELETE FROM document_snapshots WHERE seq IN (
      SELECT seq FROM (
        SELECT seq, SUM(char_count) OVER (ORDER BY seq DESC) AS running FROM document_snapshots
      ) WHERE running > ${budget}
    )
  `).changes;
  return trimmedPerDocument + trimmedGlobal;
}

export function listSnapshots(
  db: Db,
  ownerKind: DocumentOwnerKind,
  ownerId: string,
): DocumentSnapshotSummary[] {
  return queryDb(db)
    .select({
      seq: documentSnapshots.seq,
      createdAt: documentSnapshots.created_at,
      charCount: documentSnapshots.char_count,
    })
    .from(documentSnapshots)
    .where(and(eq(documentSnapshots.owner_kind, ownerKind), eq(documentSnapshots.owner_id, ownerId)))
    .orderBy(desc(documentSnapshots.seq))
    .all();
}

export function getSnapshot(
  db: Db,
  ownerKind: DocumentOwnerKind,
  ownerId: string,
  seq: number,
): DocumentSnapshotRow | null {
  // SAFETY: 无投影 select() 返回该表全部列，widen 成列名映射的记录类型是等价的
  const row = queryDb(db)
    .select()
    .from(documentSnapshots)
    .where(
      and(
        eq(documentSnapshots.owner_kind, ownerKind),
        eq(documentSnapshots.owner_id, ownerId),
        eq(documentSnapshots.seq, seq),
      ),
    )
    .get() as unknown as Record<string, unknown> | undefined;
  return row === undefined ? null : rowToSnapshot(row);
}

export function deleteSnapshotsByOwner(db: Db, ownerKind: DocumentOwnerKind, ownerId: string): number {
  return queryDb(db)
    .delete(documentSnapshots)
    .where(and(eq(documentSnapshots.owner_kind, ownerKind), eq(documentSnapshots.owner_id, ownerId)))
    .run().changes;
}