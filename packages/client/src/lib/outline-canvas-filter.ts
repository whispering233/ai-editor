import type { CanvasChapterCard } from "./outline-canvas-layout";
import type { CanvasPlotEdge } from "./outline-canvas-edges";

export interface CanvasFilter {
  statuses: string[];
  tags: string[];
  volumeIds: string[];
}

export const EMPTY_CANVAS_FILTER: CanvasFilter = { statuses: [], tags: [], volumeIds: [] };

export function isCanvasFilterActive(filter: CanvasFilter): boolean {
  return filter.statuses.length > 0 || filter.tags.length > 0 || filter.volumeIds.length > 0;
}

export function matchCanvasChapterFilter(card: CanvasChapterCard, filter: CanvasFilter): boolean {
  if (filter.volumeIds.length > 0 && !filter.volumeIds.includes(card.volumeId)) {
    return false;
  }
  if (filter.statuses.length > 0 && !filter.statuses.includes(card.status ?? "draft")) {
    return false;
  }
  if (filter.tags.length > 0 && !card.tags.some((tag) => filter.tags.includes(tag))) {
    return false;
  }
  return true;
}

export function canvasTagOptions(cards: readonly CanvasChapterCard[]): string[] {
  const counts = new Map<string, number>();
  for (const card of cards) {
    for (const tag of new Set(card.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
}

export interface CanvasVolumeOption {
  id: string;
  label: string;
}

export function canvasVolumeOptions(
  cards: readonly CanvasChapterCard[],
): CanvasVolumeOption[] {
  const volumes = new Map<string, string>();
  for (const card of cards) {
    if (card.volumeId !== "" && !volumes.has(card.volumeId)) {
      volumes.set(card.volumeId, card.volumeLabel);
    }
  }
  return [...volumes].map(([id, label]) => ({ id, label }));
}

export function applyCanvasFilter(
  cards: readonly CanvasChapterCard[],
  edges: readonly CanvasPlotEdge[],
  filter: CanvasFilter,
): { matchedIds: ReadonlySet<string>; edges: CanvasPlotEdge[] } {
  const matchedIds = new Set(
    cards.filter((card) => matchCanvasChapterFilter(card, filter)).map((card) => card.id),
  );
  return {
    matchedIds,
    edges: edges.filter((edge) => matchedIds.has(edge.source) && matchedIds.has(edge.target)),
  };
}
