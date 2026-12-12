import {
  addDays,
  charsByDate,
  weekdayIndex,
  WRITING_HEAT_THRESHOLDS,
  WRITING_STATS_WEEKDAYS,
  type WritingStatsDay,
} from "./writing-stats";

export const DEFAULT_WRITING_GOAL = WRITING_HEAT_THRESHOLDS[1];
export const WRITING_GOAL_MIN = 1;
export const WRITING_GOAL_MAX = 100_000;
export const WRITING_GOAL_STEP = 100;

export const GOAL_GRID_SIZE = 10;
export const GOAL_GRID_CELLS = GOAL_GRID_SIZE * GOAL_GRID_SIZE;

export function isValidWritingGoal(value: number): boolean {
  return Number.isInteger(value) && value >= WRITING_GOAL_MIN && value <= WRITING_GOAL_MAX;
}

export function clampWritingGoal(value: number): number {
  return Math.min(WRITING_GOAL_MAX, Math.max(WRITING_GOAL_MIN, Math.round(value)));
}

export const WRITING_WEEKDAY_INDEXES: readonly number[] = WRITING_STATS_WEEKDAYS.map(
  (_, index) => index,
);

export interface WritingGoalPreference {
  goal: number;
  enabled: boolean;
  writingDays: number[];
}

export function defaultWritingGoalPreference(): WritingGoalPreference {
  return {
    goal: DEFAULT_WRITING_GOAL,
    enabled: true,
    writingDays: [...WRITING_WEEKDAY_INDEXES],
  };
}

const WRITING_GOAL_STORAGE_PREFIX = "ai-editor:writing-goal:";

export function writingGoalStorageKey(projectId: string | null): string | null {
  return projectId === null ? null : `${WRITING_GOAL_STORAGE_PREFIX}${projectId}`;
}

function normalizeWritingDays(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const days = new Set<number>();
  for (const item of value) {
    if (typeof item !== "number" || !Number.isInteger(item)) return null;
    if (item < 0 || item > WRITING_WEEKDAY_INDEXES.length - 1) return null;
    if (days.has(item)) return null;
    days.add(item);
  }
  return [...days].sort((a, b) => a - b);
}

export function parseWritingGoalPreference(raw: string | null): WritingGoalPreference {
  if (!raw) return defaultWritingGoalPreference();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return defaultWritingGoalPreference();
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return defaultWritingGoalPreference();
  const rec = data as Record<string, unknown>;
  const goal = rec.goal;
  const writingDays = normalizeWritingDays(rec.writingDays);
  if (typeof goal !== "number" || !Number.isFinite(goal) || goal <= 0)
    return defaultWritingGoalPreference();
  if (typeof rec.enabled !== "boolean" || writingDays === null) return defaultWritingGoalPreference();
  return { goal: clampWritingGoal(goal), enabled: rec.enabled, writingDays };
}

export interface GoalProgress {
  chars: number;
  reached: boolean;
}

export function goalPercent(chars: number, goal: number): number {
  if (!Number.isFinite(chars) || !Number.isFinite(goal) || goal <= 0 || chars <= 0) return 0;
  return Math.floor((chars / goal) * 100);
}

export function goalGridFilled(chars: number, goal: number): number {
  if (!Number.isFinite(chars) || !Number.isFinite(goal) || goal <= 0 || chars <= 0) return 0;
  return Math.min(GOAL_GRID_CELLS, Math.floor((chars / goal) * GOAL_GRID_CELLS));
}

export function goalProgress(
  days: readonly WritingStatsDay[],
  today: string,
  goal: number,
): GoalProgress {
  const chars = charsByDate(days).get(today) ?? 0;
  return { chars, reached: chars >= goal };
}

export function currentStreak(
  days: readonly WritingStatsDay[],
  today: string,
  goal: number,
  writingDays: readonly number[],
): number {
  if (days.length === 0) return 0;
  const chars = charsByDate(days);
  const required = new Set(writingDays.length === 0 ? WRITING_WEEKDAY_INDEXES : writingDays);
  const earliest = days.reduce((min, entry) => (entry.date < min ? entry.date : min), days[0].date);
  let streak = 0;
  for (let key = today; key >= earliest; key = addDays(key, -1)) {
    if (!required.has(weekdayIndex(key))) continue;
    if ((chars.get(key) ?? 0) >= goal) streak += 1;
    else if (key !== today) break;
  }
  return streak;
}
