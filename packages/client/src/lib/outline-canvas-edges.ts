import type { CreateRelationBody, RelationSummaryItem } from "./api";

export const PLOT_EDGE_RELATION_TYPE = "plot_edge";

export const PLOT_EDGE_DIM_OPACITY = 0.25;

export interface CanvasPlotEdge {
  id: string;
  source: string;
  target: string;
  label: string;
}

export function plotEdgeLabel(metadata: Record<string, unknown> | undefined): string {
  const label = metadata?.label;
  return typeof label === "string" ? label.trim() : "";
}

export function canvasPlotEdges(
  relations: readonly RelationSummaryItem[] | null,
  visibleChapterIds: ReadonlySet<string>,
): CanvasPlotEdge[] {
  const edges: CanvasPlotEdge[] = [];
  for (const relation of relations ?? []) {
    if (relation.relationType !== PLOT_EDGE_RELATION_TYPE) continue;
    const { sourceId, targetId } = relation;
    if (sourceId === targetId) continue;
    if (!visibleChapterIds.has(sourceId) || !visibleChapterIds.has(targetId)) continue;
    edges.push({ id: relation.id, source: sourceId, target: targetId, label: plotEdgeLabel(relation.metadata) });
  }
  return edges;
}

export function plotEdgeCreatePayload(
  source: string | null | undefined,
  target: string | null | undefined,
): CreateRelationBody | null {
  if (source === null || source === undefined || source === "") return null;
  if (target === null || target === undefined || target === "") return null;
  if (source === target) return null;
  return {
    source_type: "outline_node",
    source_id: source,
    target_type: "outline_node",
    target_id: target,
    relation_type: PLOT_EDGE_RELATION_TYPE,
  };
}

export function adjacentPlotEdgeIds(
  edges: readonly CanvasPlotEdge[],
  focusedNodeId: string | null,
): Set<string> {
  const ids = new Set<string>();
  if (focusedNodeId === null) return ids;
  for (const edge of edges) {
    if (edge.source === focusedNodeId || edge.target === focusedNodeId) ids.add(edge.id);
  }
  return ids;
}

export function plotEdgeDeleteTargets(
  edges: readonly CanvasPlotEdge[],
  deletedIds: readonly string[],
): CanvasPlotEdge[] {
  const wanted = new Set(deletedIds);
  return edges.filter((edge) => wanted.has(edge.id));
}
