import { asc, sql } from "drizzle-orm";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { writingStatsDaily } from "../tables.js";

export interface WritingStatsDay {
  date: string;
  chars: number;
}

export function addWritingChars(db: Db, date: string, chars: number, now: string): void {
  if (!Number.isInteger(chars) || chars <= 0) {
    throw new Error(`addWritingChars: chars 必须是正整数，收到 ${String(chars)}`);
  }
  queryDb(db)
    .insert(writingStatsDaily)
    .values({ stat_date: date, chars, updated_at: now })
    .onConflictDoUpdate({
      target: writingStatsDaily.stat_date,
      set: {
        chars: sql`${writingStatsDaily.chars} + excluded.chars`,
        updated_at: now,
      },
    })
    .run();
}

export function listWritingStats(db: Db): WritingStatsDay[] {
  return queryDb(db)
    .select({ date: writingStatsDaily.stat_date, chars: writingStatsDaily.chars })
    .from(writingStatsDaily)
    .orderBy(asc(writingStatsDaily.stat_date))
    .all();
}