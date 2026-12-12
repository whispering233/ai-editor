import {
  SNAPSHOT_DAILY_BUCKETS,
  SNAPSHOT_RECENT_KEEP,
  SNAPSHOT_WEEKLY_BUCKETS,
} from "@whispering233/ai-editor-shared";
import { ApiError, type ChapterSnapshotSummary } from "./api";
import { formatTextLength } from "./manuscript";

export const HISTORY_EMPTY_TEXT = "还没有历史版本：每次保存会自动留存改动前的正文";

export const HISTORY_RETENTION_TEXT = `自动保留：最近 ${SNAPSHOT_RECENT_KEEP} 份 + 每日 1 份（${SNAPSHOT_DAILY_BUCKETS} 天）+ 每周 1 份（${SNAPSHOT_WEEKLY_BUCKETS} 周）`;

export interface ChapterHistoryRow {
  seq: number;
  relative: string;
  absolute: string;
  charCountText: string;
  deltaText: string;
}

function parsedAt(iso: string): number | null {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function formatSnapshotRelative(createdAt: string, now: number): string {
  const at = parsedAt(createdAt);
  if (at === null) return "时间未知";
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return `${Math.floor(days / 30)} 个月前`;
}

export function formatSnapshotAbsolute(createdAt: string): string {
  const at = parsedAt(createdAt);
  if (at === null) return "时间未知";
  const date = new Date(at);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function describeCharDelta(snapshotCharCount: number, currentCharCount: number): string {
  const diff = snapshotCharCount - currentCharCount;
  if (diff === 0) return "与当前字数相同";
  return diff > 0 ? `比当前多 ${diff} 字` : `比当前少 ${-diff} 字`;
}

export function chapterHistoryRows(
  snapshots: ChapterSnapshotSummary[],
  currentCharCount: number,
  now: number,
): ChapterHistoryRow[] {
  return snapshots.map((snapshot) => ({
    seq: snapshot.seq,
    relative: formatSnapshotRelative(snapshot.createdAt, now),
    absolute: formatSnapshotAbsolute(snapshot.createdAt),
    charCountText: formatTextLength(snapshot.charCount) ?? "0 字",
    deltaText: describeCharDelta(snapshot.charCount, currentCharCount),
  }));
}

export function historyErrorText(err: unknown): string {
  return err instanceof ApiError ? err.message : "网络请求失败，无法读取历史版本";
}

export function restoreErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "SNAPSHOT_NOT_FOUND") return "该版本已不存在（可能已被清理），已刷新列表";
    return err.message;
  }
  return "网络请求失败，请重试";
}