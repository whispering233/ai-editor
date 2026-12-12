import type { WritingStatsRes } from "@whispering233/ai-editor-shared";
import { currentStreak, goalProgress, type WritingGoalPreference } from "./writing-goal";
import { formatChars } from "./writing-stats";

export const WRITING_PROGRESS_REFRESH_MS = 60_000;

export function shouldRefreshProgress(lastRefreshAt: number | null, now: number): boolean {
  return lastRefreshAt === null || now - lastRefreshAt >= WRITING_PROGRESS_REFRESH_MS;
}

export interface WritingProgressMeta {
  text: string;
  reached: boolean;
}

export function writingProgressMeta(
  stats: WritingStatsRes | null,
  preference: WritingGoalPreference,
): WritingProgressMeta | null {
  if (stats === null || !preference.enabled || stats.days.length === 0) return null;
  const progress = goalProgress(stats.days, stats.today, preference.goal);
  const streak = currentStreak(stats.days, stats.today, preference.goal, preference.writingDays);
  return {
    text: `今日 ${formatChars(progress.chars)} / ${formatChars(preference.goal)} 字 · 连续 ${streak} 天`,
    reached: progress.reached,
  };
}
