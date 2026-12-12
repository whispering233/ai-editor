import type { VisibleOutlineNumbering } from "./outline-numbering.js";

export interface NovelRangeInput {
  fromChapterId?: string;
  toChapterId?: string;
}

export type NovelRangeFailureReason =
  | "chapter_not_found"
  | "reversed";

export type NovelRangeResult =
  | { ok: true; chapterIds: ReadonlySet<string> }
  | { ok: false; reason: NovelRangeFailureReason };

export function resolveNovelRange(
  numbering: VisibleOutlineNumbering,
  range: NovelRangeInput,
): NovelRangeResult {
  const order = numbering.chapters.map((chapter) => chapter.chapterId);
  const { fromChapterId, toChapterId } = range;
  if (fromChapterId === undefined && toChapterId === undefined) {
    return { ok: true, chapterIds: new Set(order) };
  }
  const start = fromChapterId === undefined ? 0 : order.indexOf(fromChapterId);
  const end = toChapterId === undefined ? order.length - 1 : order.indexOf(toChapterId);
  if ((fromChapterId !== undefined && start === -1) || (toChapterId !== undefined && end === -1)) {
    return { ok: false, reason: "chapter_not_found" };
  }
  if (end < start) return { ok: false, reason: "reversed" };
  return { ok: true, chapterIds: new Set(order.slice(start, end + 1)) };
}
