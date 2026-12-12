import {
  RELATION_TYPES,
  RELATION_TYPE_META,
  type EntityTypeValue,
  type RelationType,
} from "../constants/entity.js";
import type { OutlineNodeType } from "../types/outline.js";

export type RelationEndpointRef = {
  type: EntityTypeValue | "outline_node" | "*";
  nodeType?: OutlineNodeType;
};

function endpointMatches(declared: RelationEndpointRef, actual: RelationEndpointRef): boolean {
  if (declared.type === "*") return true;
  return (
    declared.type === actual.type &&
    (declared.nodeType === undefined || actual.nodeType === undefined || declared.nodeType === actual.nodeType)
  );
}

export function relationTypeAllowedFor(type: string, from: RelationEndpointRef, to: RelationEndpointRef): boolean {
  if (!Object.hasOwn(RELATION_TYPE_META, type)) return true;
  const endpoints = RELATION_TYPE_META[type as RelationType].endpoints;
  if (endpoints === undefined) return true;
  return endpoints.some((pair) => endpointMatches(pair.from, from) && endpointMatches(pair.to, to));
}

export function allowedRelationTypes(from: RelationEndpointRef, to: RelationEndpointRef): RelationType[] {
  return RELATION_TYPES.filter((type) => relationTypeAllowedFor(type, from, to));
}

export const RELATION_TYPE_MAX_LENGTH = 32;

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

export function normalizeRelationType(value: string): string {
  return value.trim();
}

export function relationTypeSyntaxError(value: unknown): string | null {
  if (typeof value !== "string") return "关系类型必须是字符串";
  const trimmed = value.trim();
  if (trimmed === "") return "关系类型不能为空";
  if (CONTROL_CHAR_RE.test(value)) return "关系类型不能包含控制字符";
  if (trimmed.length > RELATION_TYPE_MAX_LENGTH) {
    return `关系类型不能超过 ${RELATION_TYPE_MAX_LENGTH} 个字符`;
  }
  return null;
}
