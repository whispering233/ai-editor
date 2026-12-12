import type { EntityType, SearchChapterHit, SearchEntityHit } from "@whispering233/ai-editor-shared";
import { entityDetailPath } from "./entity-paths";
import { OUTLINE_SEARCH_LIMIT, type OutlineSearchableType, type OutlineSearchHit } from "./outline-search";
import { isEditableShortcutTarget } from "./panel-shortcuts";

export const COMMAND_PALETTE_KEY = "k";

export function isCommandPaletteShortcut(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target?: { closest(selector: string): object | null } | null;
}): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
  if (e.key.toLowerCase() !== COMMAND_PALETTE_KEY) return false;
  return !isEditableShortcutTarget(e.target);
}

export const PALETTE_GROUPS = ["structure", "chapter", "entity"] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

export const PALETTE_GROUP_LABELS: Record<PaletteGroup, string> = {
  structure: "结构",
  chapter: "正文",
  entity: "创作要素",
};

export const PALETTE_GROUP_LIMIT = OUTLINE_SEARCH_LIMIT;

export type PaletteRowBadge =
  | { kind: "outline"; type: OutlineSearchableType }
  | { kind: "entity"; type: EntityType };

export interface PaletteRow {
  key: string;
  group: PaletteGroup;
  label: string;
  detail: string | null;
  path: string;
  badge: PaletteRowBadge | null;
}

export interface PaletteInput {
  structure: readonly OutlineSearchHit[];
  chapters: readonly SearchChapterHit[];
  entities: readonly SearchEntityHit[];
}

export function buildPaletteRows(input: PaletteInput): PaletteRow[] {
  const rows: PaletteRow[] = [];

  for (const hit of input.structure.slice(0, PALETTE_GROUP_LIMIT)) {
    rows.push({
      key: `structure:${hit.id}`,
      group: "structure",
      label: hit.title,
      detail: hit.field === "title" ? "标题命中" : "摘要命中",
      path: hit.type === "chapter" ? `/writing/${hit.id}` : `/outline/${hit.id}`,
      badge: { kind: "outline", type: hit.type },
    });
  }

  for (const hit of input.chapters.slice(0, PALETTE_GROUP_LIMIT)) {
    rows.push({
      key: `chapter:${hit.chapterId}`,
      group: "chapter",
      label: `第${hit.chapterNumber}章 ${hit.title}`,
      detail: hit.snippet,
      path: `/writing/${hit.chapterId}`,
      badge: null,
    });
  }

  for (const hit of input.entities.slice(0, PALETTE_GROUP_LIMIT)) {
    rows.push({
      key: `entity:${hit.type}:${hit.id}`,
      group: "entity",
      label: hit.name,
      detail: null,
      path: entityDetailPath(hit.type, hit.id),
      badge: { kind: "entity", type: hit.type },
    });
  }

  return rows;
}

export interface PaletteGroupRows {
  group: PaletteGroup;
  label: string;
  rows: ReadonlyArray<{ row: PaletteRow; index: number }>;
}

export function groupPaletteRows(rows: readonly PaletteRow[]): PaletteGroupRows[] {
  const grouped: PaletteGroupRows[] = [];
  let index = 0;
  for (const group of PALETTE_GROUPS) {
    const entries = rows
      .filter((row) => row.group === group)
      .map((row) => ({ row, index: index++ }));
    if (entries.length > 0) {
      grouped.push({ group, label: PALETTE_GROUP_LABELS[group], rows: entries });
    }
  }
  return grouped;
}
