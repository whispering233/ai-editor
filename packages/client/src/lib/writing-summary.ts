export const CHAPTER_SUMMARY_MESSAGE = "请读本章正文，然后提案更新本章的实际摘要";

export function canRequestChapterSummary(charCount: number): boolean {
  return charCount > 0;
}