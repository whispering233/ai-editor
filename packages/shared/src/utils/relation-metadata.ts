export type RelationMetadata = { label?: string; description?: string };

export function normalizeRelationMetadata(input: unknown): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) return result;
  for (const [key, value] of Object.entries(input)) {
    if (key === "label" || key === "description") {
      if (typeof value !== "string") continue;
      const trimmed = value.trim();
      if (trimmed !== "") result[key] = trimmed;
      continue;
    }
    result[key] = value;
  }
  return result;
}
