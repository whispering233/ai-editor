// 章区间范围（2026-12）：四条正文出口（md / TXT / EPUB / DOCX）共用的**唯一解析点**
//
// 契约 = `docs/api/10-api-project.md`「章区间范围」：
// - 过滤只发生在导出取数层；**编号不重编**（范围内的 `第7章` 仍是全书第 7 章）
// - 区间内至少命中一章的卷照常输出卷标题；一章都没命中的卷整体不输出
// - 解析失败（id 不存在 / 不可见 / 不是章 / `to` 早于 `from` / 范围内无可见章）→ 调用方转 400
//
// 为什么返回结果对象而不是抛错：shared 不 import HTTP 语义（错误码在 server）；这里只报「为什么不行」。

import type { VisibleOutlineNumbering } from "./outline-numbering.js";

/** 区间入参（都省略 = 全书） */
export interface NovelRangeInput {
  fromChapterId?: string;
  toChapterId?: string;
}

/** 解析失败的原因（server 按它出 400 文案；shared 不认 HTTP） */
export type NovelRangeFailureReason =
  | "chapter_not_found" // id 不在可见章序列里（不存在 / 已软删 / 不是章 / 不可见）
  | "reversed" // to 早于 from
  | "empty"; // 区间内没有可见章

export type NovelRangeResult =
  | { ok: true; chapterIds: ReadonlySet<string> }
  | { ok: false; reason: NovelRangeFailureReason };

/**
 * 把「起点 / 终点章 id」解析成**要导出的章 id 集合**（按全书可见章序切片，含两端）。
 *
 * 两个 id 都必须是**可见章**：可见章序以外的一切（软删章、卷、场、拼错的 id）一律按
 * `chapter_not_found` 拒绝——静默忽略会让作者以为导出了整段，实际少了几章。
 */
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
  const chapterIds = new Set(order.slice(start, end + 1));
  if (chapterIds.size === 0) return { ok: false, reason: "empty" };
  return { ok: true, chapterIds };
}

/** 卷 → 该卷在区间内的章（顺序 = 阅读序）；没有命中章的卷不出现在结果里 */
export function volumeChaptersInRange(
  numbering: VisibleOutlineNumbering,
  chapterIds: ReadonlySet<string>,
): Map<string, string[]> {
  const byVolume = new Map<string, string[]>();
  for (const chapter of numbering.chapters) {
    if (!chapterIds.has(chapter.chapterId)) continue;
    const list = byVolume.get(chapter.volumeId);
    if (list === undefined) byVolume.set(chapter.volumeId, [chapter.chapterId]);
    else list.push(chapter.chapterId);
  }
  return byVolume;
}
