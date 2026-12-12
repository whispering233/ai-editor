import type { CreateRelationBody, RelationSummaryItem } from "./api";

export const OCCURS_IN = "occurs_in";

export const OCCURS_AT = "occurs_at";

export function occursInRelations(
  relations: readonly RelationSummaryItem[],
  eventId: string,
): RelationSummaryItem[] {
  return relations.filter((r) => r.relationType === OCCURS_IN && r.sourceId === eventId);
}

export function buildOccursRelationBody(eventId: string, nodeId: string): CreateRelationBody {
  return {
    source_type: "event",
    source_id: eventId,
    target_type: "outline_node",
    target_id: nodeId,
    relation_type: OCCURS_IN,
  };
}

export function mountedTimepointId(
  relations: readonly RelationSummaryItem[],
  eventId: string,
): string | null {
  const mounted = relations.find(
    (r) => r.relationType === OCCURS_AT && r.sourceType === "timepoint" && r.targetId === eventId,
  );
  return mounted === undefined ? null : mounted.sourceId;
}

export function buildOccursAtRelationBody(
  timepointId: string,
  eventId: string,
): CreateRelationBody {
  return {
    source_type: "timepoint",
    source_id: timepointId,
    target_type: "event",
    target_id: eventId,
    relation_type: OCCURS_AT,
  };
}
