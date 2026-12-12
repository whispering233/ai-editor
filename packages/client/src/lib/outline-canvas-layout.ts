import type { OutlineStatus, OutlineTree } from "@whispering233/ai-editor-shared";
import { OUTLINE_STATUS, numberVisibleOutline } from "@whispering233/ai-editor-shared";
import { findNode } from "./outline-tree";
import { outlineTagsFromData } from "./outline-tags";

export const CANVAS_CHAPTERS_PER_ROW = 5;
export const CANVAS_CARD_WIDTH = 220;
export const CANVAS_CARD_HEIGHT_BASE = 68;
export const CANVAS_CARD_HEIGHT = 92;
export const CANVAS_CARD_GAP = 24;
export const CANVAS_MIN_ZOOM = 0.25;
export const CANVAS_MAX_ZOOM = 2;
export const CANVAS_LOD_FULL_MIN_ZOOM = 0.72;
export const CANVAS_INITIAL_MIN_ZOOM = 0.85;
export const CANVAS_VIEW_PADDING = 24;

const CANVAS_STORAGE_PREFIX = "ai-editor:canvas:";
const CANVAS_STATE_VERSION = 3;

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasViewport extends CanvasPoint {
  zoom: number;
}

export interface CanvasBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CanvasLodLevel = "full" | "far";

export interface CanvasCardHeightInput {
  status?: OutlineStatus;
  tags?: readonly string[];
}

export function canvasCardHeight(card: CanvasCardHeightInput): number {
  const hasStatus = card.status !== undefined && card.status !== "draft";
  return hasStatus || (card.tags?.length ?? 0) > 0 ? CANVAS_CARD_HEIGHT : CANVAS_CARD_HEIGHT_BASE;
}

export interface CanvasSavedState {
  nodes: Record<string, CanvasPoint>;
  viewport?: CanvasViewport;
}

export interface CanvasChapterCard {
  id: string;
  title: string;
  volumeId: string;
  volumeLabel: string;
  chapterNumber: number;
  chapterLabel: string;
  sceneCount: number;
  written: boolean;
  tags: string[];
  status?: OutlineStatus;
}

function enumField<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

export function canvasChapterCards(tree: OutlineTree | null): CanvasChapterCard[] {
  const { chapters } = numberVisibleOutline(tree);
  return chapters.map((chapter) => {
    const node = findNode(tree?.children ?? [], chapter.chapterId);
    const scenes = node?.type === "chapter" ? (node.children ?? []) : [];
    const data = node?.data ?? {};
    const status = enumField(data.status, OUTLINE_STATUS);
    return {
      id: chapter.chapterId,
      title: chapter.chapterTitle,
      volumeId: chapter.volumeId,
      volumeLabel: chapter.volumeLabel,
      chapterNumber: chapter.chapterNumber,
      chapterLabel: chapter.chapterLabel,
      sceneCount: scenes.filter((scene) => scene.deleted !== true).length,
      written: (node?.metadata?.textLength ?? 0) > 0,
      tags: outlineTagsFromData(data),
      ...(status === undefined ? {} : { status }),
    };
  });
}

export function layoutCanvasChapters(
  chapters: readonly (CanvasCardHeightInput & { id: string })[],
  savedNodes: Record<string, CanvasPoint>,
): Record<string, CanvasPoint> {
  const positions: Record<string, CanvasPoint> = {};
  let y = 0;
  for (let start = 0; start < chapters.length; start += CANVAS_CHAPTERS_PER_ROW) {
    const row = chapters.slice(start, start + CANVAS_CHAPTERS_PER_ROW);
    row.forEach((chapter, column) => {
      positions[chapter.id] = savedNodes[chapter.id] ?? {
        x: column * (CANVAS_CARD_WIDTH + CANVAS_CARD_GAP),
        y,
      };
    });
    y += Math.max(...row.map(canvasCardHeight)) + CANVAS_CARD_GAP;
  }
  return positions;
}

export function canvasLodLevel(zoom: number): CanvasLodLevel {
  return zoom >= CANVAS_LOD_FULL_MIN_ZOOM ? "full" : "far";
}

export function canvasContentBounds(
  positions: Record<string, CanvasPoint>,
  cards: readonly (CanvasCardHeightInput & { id: string })[],
): CanvasBounds | null {
  const entries = Object.entries(positions);
  if (entries.length === 0) return null;
  const heights = new Map(cards.map((card) => [card.id, canvasCardHeight(card)]));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [id, point] of entries) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x + CANVAS_CARD_WIDTH);
    maxY = Math.max(maxY, point.y + (heights.get(id) ?? CANVAS_CARD_HEIGHT_BASE));
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function resolveInitialViewport(
  bounds: CanvasBounds | null,
  canvas: { width: number; height: number },
): CanvasViewport {
  if (bounds === null || canvas.width <= 0 || canvas.height <= 0) {
    return { x: 0, y: 0, zoom: 1 };
  }
  const fitZoom = Math.min(
    1,
    (canvas.width - CANVAS_VIEW_PADDING * 2) / bounds.width,
    (canvas.height - CANVAS_VIEW_PADDING * 2) / bounds.height,
  );
  if (fitZoom >= CANVAS_INITIAL_MIN_ZOOM) {
    return {
      x: (canvas.width - bounds.width * fitZoom) / 2 - bounds.x * fitZoom,
      y: (canvas.height - bounds.height * fitZoom) / 2 - bounds.y * fitZoom,
      zoom: fitZoom,
    };
  }
  const zoom = CANVAS_INITIAL_MIN_ZOOM;
  return {
    x: CANVAS_VIEW_PADDING - bounds.x * zoom,
    y: CANVAS_VIEW_PADDING - bounds.y * zoom,
    zoom,
  };
}

export function pruneCanvasPositions(
  chapters: readonly { id: string }[],
  savedNodes: Record<string, CanvasPoint>,
): Record<string, CanvasPoint> {
  const visible = new Set(chapters.map((chapter) => chapter.id));
  return Object.fromEntries(
    Object.entries(savedNodes).filter(([id]) => visible.has(id)),
  ) as Record<string, CanvasPoint>;
}

export function canvasStorageKey(projectId: string): string {
  return `${CANVAS_STORAGE_PREFIX}${projectId}`;
}

function toPoint(value: unknown): CanvasPoint | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y } = value as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function toViewport(value: unknown): CanvasViewport | null {
  const point = toPoint(value);
  if (point === null) return null;
  const zoom = (value as Record<string, unknown>).zoom;
  if (typeof zoom !== "number" || !Number.isFinite(zoom)) return null;
  return { ...point, zoom: Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, zoom)) };
}

export function parseCanvasState(raw: string | null): CanvasSavedState {
  if (raw === null) return { nodes: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { nodes: {} };
  }
  if (typeof parsed !== "object" || parsed === null) return { nodes: {} };
  const record = parsed as Record<string, unknown>;
  if (record.version !== CANVAS_STATE_VERSION) return { nodes: {} };
  const nodes: Record<string, CanvasPoint> = {};
  if (typeof record.nodes === "object" && record.nodes !== null) {
    for (const [id, value] of Object.entries(record.nodes)) {
      const point = toPoint(value);
      if (point !== null) nodes[id] = point;
    }
  }
  const viewport = toViewport(record.viewport);
  return viewport === null ? { nodes } : { nodes, viewport };
}

export function readCanvasState(projectId: string | null): CanvasSavedState {
  if (projectId === null) return { nodes: {} };
  try {
    return parseCanvasState(localStorage.getItem(canvasStorageKey(projectId)));
  } catch {
    return { nodes: {} };
  }
}

export function writeCanvasState(projectId: string | null, state: CanvasSavedState): void {
  if (projectId === null) return;
  try {
    const payload = {
      version: CANVAS_STATE_VERSION,
      nodes: state.nodes,
      ...(state.viewport === undefined ? {} : { viewport: state.viewport }),
    };
    localStorage.setItem(canvasStorageKey(projectId), JSON.stringify(payload));
  } catch {
  }
}
