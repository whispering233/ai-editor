export const WRITING_HEADER_FOLD_MIN_WIDTH = 340;

export type ChapterHeaderDensity = "full" | "compact";

export function chapterHeaderDensity(width: number | null): ChapterHeaderDensity {
  if (width === null) return "compact";
  return width < WRITING_HEADER_FOLD_MIN_WIDTH ? "compact" : "full";
}
