export const TAG_TINTS = ["sky", "sage", "yellow"] as const;
export type TagTint = (typeof TAG_TINTS)[number];

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

const TINT_CLASS: Record<TagTint, string> = {
  sky: "bg-tag-sky",
  sage: "bg-tag-sage",
  yellow: "bg-tag-yellow",
};

export function tagTint(text: string): TagTint {
  const key = text.trim();
  if (key === "") return TAG_TINTS[0];
  return TAG_TINTS[fnv1a(key) % TAG_TINTS.length];
}

export function tagTintClass(text: string): string {
  return TINT_CLASS[tagTint(text)];
}
