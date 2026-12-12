import {
  ENTITY_TYPE_LABELS,
  HOOK_RELATION_TYPES,
  OUTLINE_NODE_TYPE_LABELS,
  RELATION_TYPES,
  RELATION_TYPE_META,
  relationTypeAllowedFor,
  relationTypeSyntaxError,
  type RelationEndpointRef,
  type RelationType,
} from "@whispering233/ai-editor-shared";
import { relationTypeLabel } from "./entity-detail";

export type RelationTypeSource = RelationEndpointRef;

const HOOK_TYPES: readonly string[] = HOOK_RELATION_TYPES;

function unknownLevelHook(type: string, from: RelationEndpointRef): boolean {
  return from.type === "outline_node" && from.nodeType === undefined && HOOK_TYPES.includes(type);
}

function dialogRelationTypeAllowed(
  type: string,
  from: RelationEndpointRef | null,
  to?: RelationEndpointRef,
): boolean {
  if (Object.hasOwn(RELATION_TYPE_META, type) && RELATION_TYPE_META[type as RelationType].group === "mount") {
    return false;
  }
  if (from === null) return true;
  if (unknownLevelHook(type, from)) return false;
  return to === undefined || relationTypeAllowedFor(type, from, to);
}

export function dialogRelationTypeOptions(
  from: RelationTypeSource | null,
  to?: RelationEndpointRef,
): string[] {
  return RELATION_TYPES.filter((t) => dialogRelationTypeAllowed(t, from, to));
}

function endpointLabel(endpoint: RelationEndpointRef): string {
  if (endpoint.type === "*") return "任意端点";
  if (endpoint.type !== "outline_node") return ENTITY_TYPE_LABELS[endpoint.type];
  if (endpoint.nodeType === undefined) return "大纲节点";
  return OUTLINE_NODE_TYPE_LABELS[endpoint.nodeType as keyof typeof OUTLINE_NODE_TYPE_LABELS] ?? "大纲节点";
}

export function relationEndpointError(
  type: string,
  from: RelationEndpointRef,
  to: RelationEndpointRef,
): string | null {
  if (dialogRelationTypeAllowed(type, from, to)) return null;
  return `「${relationTypeLabel(type)}」不能用于 ${endpointLabel(from)} → ${endpointLabel(to)}`;
}

export function relationSubmitError(
  type: string,
  from: RelationEndpointRef,
  to: RelationEndpointRef,
): string | null {
  return relationTypeSyntaxError(type) ?? relationEndpointError(type, from, to);
}

export interface RelationTypeUsage {
  type: string;
  count: number;
}

export function customRelationTypeUsages(
  relations: readonly { relationType: string }[],
): RelationTypeUsage[] {
  const counts = new Map<string, number>();
  for (const r of relations) {
    if ((RELATION_TYPES as readonly string[]).includes(r.relationType)) continue;
    counts.set(r.relationType, (counts.get(r.relationType) ?? 0) + 1);
  }
  return [...counts]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => (a.count !== b.count ? b.count - a.count : a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
}

export function relationTypeSelectOptions(
  baseTypes: readonly string[],
  customUsages: readonly RelationTypeUsage[],
): { value: string; label: string }[] {
  return [
    ...baseTypes.map((t) => ({ value: t, label: relationTypeLabel(t) })),
    ...customUsages.map((u) => ({ value: u.type, label: `${u.type} · ${u.count}` })),
  ];
}

export function relationTypeInputOptions(
  baseTypes: readonly string[],
  customUsages: readonly RelationTypeUsage[],
): { value: string; label: string }[] {
  return [
    ...baseTypes.map((t) => ({ value: relationTypeLabel(t), label: relationTypeLabel(t) })),
    ...customUsages.map((u) => ({ value: u.type, label: `${u.type} · ${u.count}` })),
  ];
}

export function resolveRelationTypeInput(text: string): string {
  const trimmed = text.trim();
  if ((RELATION_TYPES as readonly string[]).includes(trimmed)) return trimmed;
  const byLabel = RELATION_TYPES.find((t) => relationTypeLabel(t) === trimmed);
  return byLabel ?? trimmed;
}
