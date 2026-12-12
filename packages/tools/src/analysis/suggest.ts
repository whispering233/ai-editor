import { getEntity, listEntities, listRelations } from "@whispering233/ai-editor-db";
import { MAX_ENTITY_LIST_LIMIT } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { buildEntityGraph, intersectSets, isEntityType, throwIfAborted } from "./utils.js";
import type { SuggestConnectionsArgs } from "../schemas/index.js";

export interface ConnectionSuggestion {
  target_id: string;
  relation_type: string;
  reason: string;
}

const SUGGESTION_LIMIT = 10;

function sceneTitleOf(relations: ReadonlyArray<{ targetId: string; targetName?: string }>, sceneId: string): string {
  return relations.find((r) => r.targetId === sceneId)?.targetName ?? sceneId;
}

export function runSuggestConnections(ctx: ToolContext, args: SuggestConnectionsArgs, signal?: AbortSignal): { suggestions: ConnectionSuggestion[] } | null {
  const entity = getEntity(ctx.db, args.entity_id);
  if (entity === null) return null;
  throwIfAborted(signal);

  const candidates = listEntities(ctx.db, { type: entity.type, limit: MAX_ENTITY_LIST_LIMIT }).items.filter((c) => c.id !== entity.id);
  const allEntities = listEntities(ctx.db, { limit: MAX_ENTITY_LIST_LIMIT }).items;
  const entityName = new Map(allEntities.map((e) => [e.id, e.name]));
  if (candidates.length === 0) return { suggestions: [] };

  const relations = listRelations(ctx.db, {}, 1, ctx.outlineDir).relations;
  throwIfAborted(signal);
  const graph = buildEntityGraph(relations);
  const appearsIn = new Map<string, string[]>();
  const directlyLinked = new Set<string>();
  for (const r of relations) {
    if (r.relationType === "appears_in" && isEntityType(r.sourceType) && r.targetType === "outline_node") {
      const list = appearsIn.get(r.sourceId) ?? [];
      list.push(r.targetId);
      appearsIn.set(r.sourceId, list);
    }
    if (isEntityType(r.sourceType) && isEntityType(r.targetType)) {
      if (r.sourceId === entity.id) directlyLinked.add(r.targetId);
      if (r.targetId === entity.id) directlyLinked.add(r.sourceId);
    }
  }

  interface Scored {
    targetId: string;
    score: number;
    relationType: string;
    reason: string;
  }
  const scored: Scored[] = [];
  const myScenes = new Set(appearsIn.get(entity.id) ?? []);
  const myNeighbors = new Set(graph.get(entity.id) ?? []);
  for (const c of candidates) {
    throwIfAborted(signal);
    if (directlyLinked.has(c.id)) continue;
    const sharedScenes = intersectSets(myScenes, new Set(appearsIn.get(c.id) ?? []));
    if (sharedScenes.length > 0) {
      const sceneName = sceneTitleOf(relations, sharedScenes[0]);
      scored.push({
        targetId: c.id,
        score: 100 + sharedScenes.length,
        relationType: "ally",
        reason: `与「${c.name}」共同出现于 ${sharedScenes.length} 个场景（如「${sceneName}」），可建立相识/盟友关系`,
      });
      continue;
    }
    const sharedNeighbors = intersectSets(myNeighbors, new Set(graph.get(c.id) ?? []));
    if (sharedNeighbors.length > 0) {
      const neighborName = entityName.get(sharedNeighbors[0]) ?? sharedNeighbors[0];
      scored.push({
        targetId: c.id,
        score: sharedNeighbors.length,
        relationType: "ally",
        reason: `与「${c.name}」有 ${sharedNeighbors.length} 个共同关联实体（如「${neighborName}」），可经中间人建立关系`,
      });
    }
  }

  scored.sort((a, b) => (b.score === a.score ? a.targetId.localeCompare(b.targetId) : b.score - a.score));
  return {
    suggestions: scored.slice(0, SUGGESTION_LIMIT).map((s) => ({ target_id: s.targetId, relation_type: s.relationType, reason: s.reason })),
  };
}
