import type { WritingStatsRes } from "@whispering233/ai-editor-shared";

export type WritingStatsDay = WritingStatsRes["days"][number];

export const WRITING_STATS_WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"] as const;

export const WRITING_HEATMAP_DAYS = 365;
export const WRITING_HEATMAP_WEEKS = 53;

export const WRITING_HEAT_THRESHOLDS = [1, 200, 500, 1000] as const;

export const WRITING_HEAT_LEVELS = [0, 1, 2, 3, 4] as const;
export type WritingHeatLevel = (typeof WRITING_HEAT_LEVELS)[number];

export const STATS_TWO_COLUMN_MIN_WIDTH = 720;

export const GOAL_CARD_TWO_COLUMN_MIN_WIDTH = 600;

export const WRITING_TREND_RANGES = [
  { key: "7", label: "近7天", days: 7 },
  { key: "15", label: "近15天", days: 15 },
  { key: "30", label: "近30天", days: 30 },
  { key: "month", label: "按月", days: null },
] as const;
export type WritingTrendKey = (typeof WRITING_TREND_RANGES)[number]["key"];
export const WRITING_TREND_MONTHS = 12;

export interface DateParts {
  year: number;
  monthIndex: number;
  day: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function dateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function parseDateKey(key: string): DateParts {
  const [year, month, day] = key.split("-").map(Number);
  return { year, monthIndex: month - 1, day };
}

export function addDays(key: string, delta: number): string {
  const { year, monthIndex, day } = parseDateKey(key);
  const shifted = new Date(year, monthIndex, day + delta);
  return dateKey(shifted.getFullYear(), shifted.getMonth(), shifted.getDate());
}

export function addMonths(
  year: number,
  monthIndex: number,
  delta: number,
): { year: number; monthIndex: number } {
  const shifted = new Date(year, monthIndex + delta, 1);
  return { year: shifted.getFullYear(), monthIndex: shifted.getMonth() };
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function weekdayIndex(key: string): number {
  const { year, monthIndex, day } = parseDateKey(key);
  return (new Date(year, monthIndex, day).getDay() + 6) % 7;
}

export function monthMatrix(year: number, monthIndex: number): (string | null)[][] {
  const cells: (string | null)[] = Array.from(
    { length: weekdayIndex(dateKey(year, monthIndex, 1)) },
    () => null,
  );
  for (let day = 1; day <= daysInMonth(year, monthIndex); day += 1) {
    cells.push(dateKey(year, monthIndex, day));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const rows: (string | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) rows.push(cells.slice(index, index + 7));
  return rows;
}

export function monthLabel(year: number, monthIndex: number): string {
  return `${year}年${monthIndex + 1}月`;
}

export function dayLabel(key: string): string {
  const { monthIndex, day } = parseDateKey(key);
  return `${monthIndex + 1}月${day}日`;
}

export function lastNDays(today: string, days: number): string[] {
  return Array.from({ length: days }, (_, index) => addDays(today, index - days + 1));
}

export function lastNMonths(
  today: string,
  months: number,
): { year: number; monthIndex: number }[] {
  const { year, monthIndex } = parseDateKey(today);
  return Array.from({ length: months }, (_, index) =>
    addMonths(year, monthIndex, index - months + 1),
  );
}

export function charsByDate(days: readonly WritingStatsDay[]): Map<string, number> {
  return new Map(days.map((day) => [day.date, day.chars]));
}

export interface MonthSummary {
  chars: number;
  activeDays: number;
}

export function monthSummary(
  chars: ReadonlyMap<string, number>,
  year: number,
  monthIndex: number,
): MonthSummary {
  let total = 0;
  let activeDays = 0;
  for (let day = 1; day <= daysInMonth(year, monthIndex); day += 1) {
    const value = chars.get(dateKey(year, monthIndex, day)) ?? 0;
    if (value > 0) {
      total += value;
      activeDays += 1;
    }
  }
  return { chars: total, activeDays };
}

export interface WritingSeriesPoint {
  key: string;
  label: string;
  title: string;
  chars: number;
}

export function trendSeries(
  days: readonly WritingStatsDay[],
  today: string,
  range: WritingTrendKey,
): WritingSeriesPoint[] {
  const chars = charsByDate(days);
  if (range === "month") {
    return lastNMonths(today, WRITING_TREND_MONTHS).map(({ year, monthIndex }) => ({
      key: dateKey(year, monthIndex, 1),
      label: `${monthIndex + 1}月`,
      title: monthLabel(year, monthIndex),
      chars: monthSummary(chars, year, monthIndex).chars,
    }));
  }
  const size = WRITING_TREND_RANGES.find((option) => option.key === range)?.days ?? 0;
  return lastNDays(today, size).map((key) => ({
    key,
    label: String(parseDateKey(key).day),
    title: dayLabel(key),
    chars: chars.get(key) ?? 0,
  }));
}

export interface SeriesSummary {
  total: number;
  average: number;
  max: number;
}

export function summarizeChars(values: readonly number[]): SeriesSummary {
  if (values.length === 0) return { total: 0, average: 0, max: 0 };
  const total = values.reduce((sum, value) => sum + value, 0);
  return { total, average: Math.round(total / values.length), max: Math.max(...values) };
}

export function writingHeatLevel(chars: number): WritingHeatLevel {
  if (chars <= 0) return 0;
  let level = 0;
  for (const threshold of WRITING_HEAT_THRESHOLDS) {
    if (chars >= threshold) level += 1;
  }
  return WRITING_HEAT_LEVELS[level] ?? 0;
}

export function heatmapWindow(today: string): { from: string; to: string } {
  return { from: addDays(today, -(WRITING_HEATMAP_DAYS - 1)), to: today };
}

export function heatmapWeeks(today: string): (string | null)[][] {
  const { from } = heatmapWindow(today);
  const gridStart = addDays(from, -weekdayIndex(from));
  return Array.from({ length: WRITING_HEATMAP_WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const key = addDays(gridStart, week * 7 + weekday);
      return key < from || key > today ? null : key;
    }),
  );
}

export function formatChars(chars: number): string {
  return String(chars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}