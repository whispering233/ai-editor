export const RELATION_LABEL_MAX = 40;
export const RELATION_DESCRIPTION_MAX = 500;

export interface RelationMetadataDraft {
  label: string;
  description: string;
}

export function relationMetadataDraft(
  metadata: Record<string, unknown> | undefined,
): RelationMetadataDraft {
  return {
    label: typeof metadata?.label === "string" ? metadata.label : "",
    description: typeof metadata?.description === "string" ? metadata.description : "",
  };
}

export function buildRelationMetadataPayload(
  base: Record<string, unknown> | undefined,
  draft: RelationMetadataDraft,
): Record<string, unknown> {
  return { ...base, label: draft.label.trim(), description: draft.description.trim() };
}
