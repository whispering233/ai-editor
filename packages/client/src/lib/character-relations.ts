import { ENTITY_TYPES, RELATION_TYPES, RELATION_TYPE_META } from "@whispering233/ai-editor-shared";
import type { EntityType } from "@whispering233/ai-editor-shared";
import type { RelationSummaryItem } from "./api";
import { entityDetailPath } from "./entity-paths";
import { relationTypeLabel } from "./entity-detail";

export const INTER_CHARACTER_RELATION_TYPES: readonly string[] = RELATION_TYPES.filter(
  (t) => RELATION_TYPE_META[t].group === "character",
);

export const SYMMETRIC_CHARACTER_RELATION_TYPES: readonly string[] = RELATION_TYPES.filter(
  (t) => RELATION_TYPE_META[t].symmetric === true,
);

export interface CharacterRelationEndpoint {
  type: string;
  id: string;
  name: string;
}

export type CharacterRelationDirection = "out" | "in" | "both" | "self";

export interface CharacterRelationRow {
  key: string;
  relationId: string;
  relationType: string;
  other: CharacterRelationEndpoint;
  direction: CharacterRelationDirection;
  note: string | null;
}

export interface CharacterRelationGroup {
  relationType: string;
  rows: CharacterRelationRow[];
}

export const RELATION_NOTE_MAX_LENGTH = 120;

export interface CharacterRelationSelf {
  selfId: string;
  selfName: string;
}

function directionOf(
  relation: RelationSummaryItem,
  selfId: string,
): CharacterRelationDirection | null {
  const isSource = relation.sourceId === selfId;
  const isTarget = relation.targetId === selfId;
  if (isSource && isTarget) return "self";
  if (isSource) return "out";
  if (isTarget) return "in";
  return null;
}

export function relationOtherEndpoint(
  relation: RelationSummaryItem,
  self: CharacterRelationSelf,
): CharacterRelationEndpoint | null {
  const direction = directionOf(relation, self.selfId);
  if (direction === null) return null;
  if (direction === "self") {
    return {
      type: relation.targetType,
      id: relation.targetId,
      name: relation.targetName ?? relation.sourceName ?? self.selfName,
    };
  }
  if (direction === "out") {
    return {
      type: relation.targetType,
      id: relation.targetId,
      name: relation.targetName ?? relation.targetId,
    };
  }
  return {
    type: relation.sourceType,
    id: relation.sourceId,
    name: relation.sourceName ?? relation.sourceId,
  };
}

export function characterRelationNote(metadata: unknown): string | null {
  if (metadata === null || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const record = metadata as Record<string, unknown>;
  const label = record.label;
  if (typeof label === "string" && label.trim() !== "") {
    return label.trim().slice(0, RELATION_NOTE_MAX_LENGTH);
  }
  const keys = Object.keys(record);
  if (keys.length === 0) return null;
  try {
    const json = JSON.stringify(record);
    if (typeof json !== "string" || json === "{}") return null;
    return json.slice(0, RELATION_NOTE_MAX_LENGTH);
  } catch {
    return null;
  }
}

export function partitionCharacterRelations(
  relations: readonly RelationSummaryItem[],
  self: CharacterRelationSelf,
): { network: RelationSummaryItem[]; other: RelationSummaryItem[] } {
  const network: RelationSummaryItem[] = [];
  const other: RelationSummaryItem[] = [];
  for (const relation of relations) {
    const endpoint = relationOtherEndpoint(relation, self);
    if (endpoint !== null && endpoint.type === "character") network.push(relation);
    else other.push(relation);
  }
  return { network, other };
}

function relationTypeRank(relationType: string): number {
  const index = RELATION_TYPES.indexOf(relationType as (typeof RELATION_TYPES)[number]);
  return index === -1 ? RELATION_TYPES.length : index;
}

const DIRECTION_RANK: Record<CharacterRelationDirection, number> = {
  out: 0,
  both: 1,
  self: 2,
  in: 3,
};

function compareRows(a: CharacterRelationRow, b: CharacterRelationRow): number {
  return (
    a.other.name.localeCompare(b.other.name) ||
    a.other.id.localeCompare(b.other.id) ||
    DIRECTION_RANK[a.direction] - DIRECTION_RANK[b.direction] ||
    a.relationId.localeCompare(b.relationId)
  );
}

function toRow(
  relation: RelationSummaryItem,
  self: CharacterRelationSelf,
  direction: CharacterRelationDirection,
): CharacterRelationRow | null {
  const other = relationOtherEndpoint(relation, self);
  if (other === null) return null;
  return {
    key: `${relation.relationType}:${direction}:${relation.id}`,
    relationId: relation.id,
    relationType: relation.relationType,
    other,
    direction,
    note: characterRelationNote(relation.metadata),
  };
}

export function buildCharacterRelationGroups(
  network: readonly RelationSummaryItem[],
  self: CharacterRelationSelf,
): CharacterRelationGroup[] {
  interface Bucket {
    out: RelationSummaryItem[];
    in: RelationSummaryItem[];
    selfLoop: RelationSummaryItem[];
    other: CharacterRelationEndpoint;
  }
  const byType = new Map<string, Map<string, Bucket>>();
  for (const relation of network) {
    const direction = directionOf(relation, self.selfId);
    const endpoint = relationOtherEndpoint(relation, self);
    if (direction === null || endpoint === null) continue;
    let buckets = byType.get(relation.relationType);
    if (buckets === undefined) {
      buckets = new Map();
      byType.set(relation.relationType, buckets);
    }
    let bucket = buckets.get(endpoint.id);
    if (bucket === undefined) {
      bucket = { out: [], in: [], selfLoop: [], other: endpoint };
      buckets.set(endpoint.id, bucket);
    }
    if (direction === "self") bucket.selfLoop.push(relation);
    else if (direction === "out") bucket.out.push(relation);
    else bucket.in.push(relation);
  }

  const groups: CharacterRelationGroup[] = [];
  for (const [relationType, buckets] of byType) {
    const symmetric = SYMMETRIC_CHARACTER_RELATION_TYPES.includes(relationType);
    const rows: CharacterRelationRow[] = [];
    for (const bucket of buckets.values()) {
      for (const relation of bucket.selfLoop) {
        const row = toRow(relation, self, "self");
        if (row !== null) rows.push(row);
      }
      if (symmetric && bucket.out.length > 0 && bucket.in.length > 0) {
        const out = bucket.out[0];
        const inbound = bucket.in[0];
        rows.push({
          key: `${relationType}:both:${out.id}:${inbound.id}`,
          relationId: out.id,
          relationType,
          other: bucket.other,
          direction: "both",
          note: characterRelationNote(out.metadata) ?? characterRelationNote(inbound.metadata),
        });
      } else {
        for (const relation of [...bucket.out, ...bucket.in]) {
          const row = toRow(relation, self, directionOf(relation, self.selfId) ?? "out");
          if (row !== null) rows.push(row);
        }
      }
    }
    rows.sort(compareRows);
    groups.push({ relationType, rows });
  }
  groups.sort(
    (a, b) =>
      relationTypeRank(a.relationType) - relationTypeRank(b.relationType) ||
      a.relationType.localeCompare(b.relationType),
  );
  return groups;
}

export function buildOtherRelationRows(
  other: readonly RelationSummaryItem[],
  self: CharacterRelationSelf,
): CharacterRelationRow[] {
  const rows: CharacterRelationRow[] = [];
  for (const relation of other) {
    const direction = directionOf(relation, self.selfId);
    const row = toRow(relation, self, direction ?? "out");
    if (row !== null) rows.push(row);
  }
  rows.sort(
    (a, b) =>
      relationTypeRank(a.relationType) - relationTypeRank(b.relationType) ||
      a.relationType.localeCompare(b.relationType) ||
      compareRows(a, b),
  );
  return rows;
}

export function relationEndpointHref(type: string, id: string): string | null {
  if (type === "outline_node") return `#/outline/${id}`;
  if (!(ENTITY_TYPES as readonly string[]).includes(type)) return null;
  return `#${entityDetailPath(type as EntityType, id)}`;
}

export function characterRelationDeleteDescription(
  row: CharacterRelationRow,
  selfName: string,
): string {
  const label = relationTypeLabel(row.relationType);
  const forward = `${selfName} ${label} ${row.other.name}`;
  if (row.direction === "both") {
    return `删除关系「${forward}」？双向显示由两条独立的边合成，本次只删除「${forward}」这一条；物理删除不可恢复，可重新建立。`;
  }
  if (row.direction === "in") {
    return `删除关系「${row.other.name} ${label} ${selfName}」？物理删除不可恢复，可重新建立。`;
  }
  return `删除关系「${forward}」？物理删除不可恢复，可重新建立。`;
}
