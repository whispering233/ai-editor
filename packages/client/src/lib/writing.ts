import type {
  OutlineChapter,
  OutlineTree,
} from "@whispering233/ai-editor-shared";
import { numberOutline, walkOutline } from "./outline-tree";
import { parseLocalObject, readLocalRaw, writeLocalJson } from "./local-pref";

export interface WritingRailVolumeRow {
  kind: "volume";
  id: string;
  label: string;
  title: string;
  chapterCount: number;
}

export interface WritingRailChapterRow {
  kind: "chapter";
  id: string;
  label: string;
  title: string;
  textLength: number;
  volumeId: string | null;
}

export type WritingRailRow = WritingRailVolumeRow | WritingRailChapterRow;

function chapterRow(
  chapter: OutlineChapter,
  volumeId: string | null,
  labels: Map<string, string>,
): WritingRailChapterRow {
  return {
    kind: "chapter",
    id: chapter.id,
    label: labels.get(chapter.id) ?? "",
    title: chapter.title,
    textLength: chapter.metadata?.textLength ?? 0,
    volumeId,
  };
}

export function buildWritingRailRows(outline: OutlineTree | null): WritingRailRow[] {
  if (outline === null) return [];
  const { labels } = numberOutline(outline);
  const rows: WritingRailRow[] = [];
  walkOutline(outline.children, (node, depth, parentId) => {
    if (node.deleted === true) return false;
    if (node.type === "scene" || depth > 1) return false;
    if (node.type === "chapter") {
      rows.push(chapterRow(node, parentId, labels));
      return false;
    }
    rows.push({
      kind: "volume",
      id: node.id,
      label: labels.get(node.id) ?? "",
      title: node.title,
      chapterCount: (node.children ?? []).filter(
        (child) => child.deleted !== true && child.type === "chapter",
      ).length,
    });
  });
  return rows;
}

export const LAST_OPENED_CHAPTERS_KEY = "ai-editor:writing-last-opened";

export function parseLastOpenedChapters(raw: string | null): Record<string, string> {
  const parsed = parseLocalObject(raw);
  if (parsed === null) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "string" && value !== "") result[key] = value;
  }
  return result;
}

export function readLastOpenedChapter(projectId: string | null): string | null {
  if (projectId === null) return null;
  return parseLastOpenedChapters(readLocalRaw(LAST_OPENED_CHAPTERS_KEY))[projectId] ?? null;
}

export function writeLastOpenedChapter(projectId: string | null, chapterId: string): void {
  if (projectId === null) return;
  const map = parseLastOpenedChapters(readLocalRaw(LAST_OPENED_CHAPTERS_KEY));
  map[projectId] = chapterId;
  writeLocalJson(LAST_OPENED_CHAPTERS_KEY, map);
}

export function pickRecentChapter(outline: OutlineTree | null): string | null {
  if (outline === null) return null;
  const chapters: OutlineChapter[] = [];
  walkOutline(outline.children, (node, depth) => {
    if (node.deleted === true) return false;
    if (node.type === "chapter") {
      chapters.push(node);
      return false;
    }
    if (depth > 0) return false;
  });
  let bestId: string | null = null;
  let bestUpdatedAt: string | null = null;
  for (const chapter of chapters) {
    const updatedAt = chapter.metadata?.documentUpdatedAt;
    if (updatedAt === undefined || updatedAt === "") continue;
    if (bestUpdatedAt === null || updatedAt > bestUpdatedAt) {
      bestId = chapter.id;
      bestUpdatedAt = updatedAt;
    }
  }
  return bestId;
}

export interface LoadedChapterList<T> {
  chapterId: string;
  items: T[];
}

export function loadedForCurrentChapter<T>(
  loaded: LoadedChapterList<T> | null,
  chapterId: string | undefined,
): T[] {
  return loaded !== null && loaded.chapterId === chapterId ? loaded.items : [];
}

export function resolveWritingTarget(outline: OutlineTree | null, lastOpenedId: string | null): string | null {
  if (outline === null) return null;
  if (lastOpenedId !== null) {
    const visible = buildWritingRailRows(outline).some(
      (row) => row.kind === "chapter" && row.id === lastOpenedId,
    );
    if (visible) return lastOpenedId;
  }
  return pickRecentChapter(outline);
}

export interface WritingRailSearchPick {
  expandVolumeId: string | null;
  navigateChapterId: string | null;
  scrollVolumeId: string | null;
}

export function resolveWritingRailSearchPick(
  hit: { id: string; type: "volume" | "chapter" | "scene"; path: readonly string[] },
  collapsed: ReadonlySet<string>,
): WritingRailSearchPick {
  if (hit.type === "volume") {
    return {
      expandVolumeId: collapsed.has(hit.id) ? hit.id : null,
      navigateChapterId: null,
      scrollVolumeId: hit.id,
    };
  }
  const volumeId = hit.path.length >= 2 ? hit.path[hit.path.length - 2]! : null;
  return {
    expandVolumeId: volumeId !== null && collapsed.has(volumeId) ? volumeId : null,
    navigateChapterId: hit.id,
    scrollVolumeId: null,
  };
}
