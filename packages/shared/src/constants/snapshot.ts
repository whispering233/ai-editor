// 章级历史快照的策略常量（2026-11）——唯一定义处
//
// 数值单源（AGENTS「数值单源」）：服务端保存钩子（`server/src/routes/manuscript.ts`）与裁剪
// （`db/src/queries/document-snapshots.ts`）一律取这里；文档（`docs/db/10-db-novel.md`
// 「document_snapshots」、`docs/api/110-api-manuscript.md`「章级历史」）引用常量名，不复述数字。
// 语义：快照记「被覆盖的旧内容」，节流与去重都在服务端判定（客户端零改动）。

/** 同一章两份快照的最小间隔（毫秒）——距该章最后一份 `created_at` 不足该间隔则保存不压快照 */
export const CHAPTER_SNAPSHOT_MIN_INTERVAL_MS = 60_000;

/** 最近 N 份无条件保留（不受年龄桶影响） */
export const SNAPSHOT_RECENT_KEEP = 4;

/** 每日桶宽度（毫秒）——按距保存时刻的滚动年龄计算，不按日历日 */
export const SNAPSHOT_DAILY_BUCKET_MS = 24 * 60 * 60 * 1000;

/** 每日桶数量（最近 N 天每桶保留最新 1 份） */
export const SNAPSHOT_DAILY_BUCKETS = 7;

/** 每周桶宽度（毫秒）——按距保存时刻的滚动年龄计算，不按日历周 */
export const SNAPSHOT_WEEKLY_BUCKET_MS = 7 * 24 * 60 * 60 * 1000;

/** 每周桶数量（每日桶窗口之后再保留 N 周，每桶最新 1 份） */
export const SNAPSHOT_WEEKLY_BUCKETS = 4;

/**
 * 单章快照份数上限 = 三段分桶之和（防一章独占全局预算）。
 * **不要写成字面量**：改分桶常量会自动带上它；预算倍数再与它同值，避免上限 / 预算互相静默压回。
 */
export const MAX_SNAPSHOTS_PER_DOCUMENT =
  SNAPSHOT_RECENT_KEEP + SNAPSHOT_DAILY_BUCKETS + SNAPSHOT_WEEKLY_BUCKETS;

/** 全局预算倍数：全书快照字数上限 = 该书正文总量 × 该倍数（超出从最旧删，与每章上限同时生效） */
export const SNAPSHOT_BUDGET_MULTIPLIER = MAX_SNAPSHOTS_PER_DOCUMENT;