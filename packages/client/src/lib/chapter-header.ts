// 写作页页头折叠的纯判据（契约 = docs/ui/DESIGN.md `writing-page`「页头按正文列宽折叠」）。
//
// 宽度来源 = `hooks/use-element-width`（ResizeObserver，单源）；本文件只做纯判定，便于单测。
// 阈值 = **正文列可用宽**（编辑器 section 的内容宽，不含正文列 48px 内边距；页头自身另有 24px 内距）：
// 宽列动作组（7 枚 24px 图标 + 标题）在 ~300px 可用宽开始互相挤压，留一档余量取 340。
// 改这个数必须同步 DESIGN.md 的同值断言表（`chapter-header.test.ts` 有守卫）。
export const WRITING_HEADER_FOLD_MIN_WIDTH = 340;

export type ChapterHeaderDensity = "full" | "compact";

/**
 * 折叠判据：宽 < 阈值 → `compact`（低频动作收进「更多」）。
 * **首帧（未测到宽度）按 compact**：宁可先少两枚按钮，也不要闪一帧被裁切的页头。
 */
export function chapterHeaderDensity(width: number | null): ChapterHeaderDensity {
  if (width === null) return "compact";
  return width < WRITING_HEADER_FOLD_MIN_WIDTH ? "compact" : "full";
}
