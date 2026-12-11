// @whispering233/ai-editor-db 码字日统计读写（表见 docs/db/10-db-novel.md 「writing_stats_daily 码字日统计表」，口径见 docs/design/10-data-model.md §13.1）：只累计正增量（不扣）、日键 = 服务端本地日；**库写入唯一入口 = `addWritingChars`**（不提供改 / 删 / 重算）。
// 写入是 best-effort：调用方（`PUT /manuscript`）自行 try/catch，本层抛错即失败。时间由调用方传入（ISO 8601）。

import { asc, sql } from "drizzle-orm";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { writingStatsDaily } from "../tables.js";

/** 一天的统计（`date` = 服务端本地日 YYYY-MM-DD；`chars` 恒 > 0） */
export interface WritingStatsDay {
  date: string;
  chars: number;
}

/** 累加某本地日的正文字数（首日插入 / 已有日 upsert 累加）。 `chars` 必须是正整数——0 / 负数 / 非整数直接抛错（空日不建行，表级 CHECK 是同一条不变式）。 */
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

/** 全量统计行（按 `stat_date` 升序；只含有正增量的日期） */
export function listWritingStats(db: Db): WritingStatsDay[] {
  return queryDb(db)
    .select({ date: writingStatsDaily.stat_date, chars: writingStatsDaily.chars })
    .from(writingStatsDaily)
    .orderBy(asc(writingStatsDaily.stat_date))
    .all();
}