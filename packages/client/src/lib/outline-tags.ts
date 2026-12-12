export const OUTLINE_TAG_PREVIEW_LIMIT = 2;

export function outlineTagsFromData(data: unknown): string[] {
  if (typeof data !== "object" || data === null) return [];
  const tags = (data as { tags?: unknown }).tags;
  if (!Array.isArray(tags)) return [];
  return tags.filter((tag): tag is string => typeof tag === "string" && tag !== "");
}

export function previewOutlineTags(tags: readonly string[]): { visible: string[]; overflow: number } {
  const visible = tags.slice(0, OUTLINE_TAG_PREVIEW_LIMIT);
  return { visible, overflow: tags.length - visible.length };
}
