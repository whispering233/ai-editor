import {
  ENTITY_TYPE_LABELS,
  formatRelativeTime,
  numberVisibleOutline,
  truncate,
} from "@whispering233/ai-editor-shared";
import type {
  ChatSessionSummary,
  EntityType,
  OutlineChapter,
  OutlineNode,
  OutlineTree,
  ProjectLanguage,
} from "@whispering233/ai-editor-shared";
import type { UpdateProjectConfigBody } from "./api";
import { resolveWritingTarget } from "./writing";

export const OVERVIEW_THREE_COLUMN_MIN_WIDTH = 460;

export const OVERVIEW_ENTITY_ORDER: readonly EntityType[] = [
  "character",
  "setting",
  "location",
  "hook",
];

export interface OutlineSummary {
  volumes: number;
  chapters: number;
  scenes: number;
  updatedAt: string | null;
}

export function summarizeOutline(nodes: readonly OutlineNode[]): OutlineSummary {
  const acc: OutlineSummary = { volumes: 0, chapters: 0, scenes: 0, updatedAt: null };
  const walk = (list: readonly OutlineNode[]): void => {
    for (const node of list) {
      if (node.type === "volume") acc.volumes += 1;
      else if (node.type === "chapter") acc.chapters += 1;
      else acc.scenes += 1;
      if (acc.updatedAt === null || node.updatedAt > acc.updatedAt) acc.updatedAt = node.updatedAt;
      if (node.type !== "scene") walk(node.children ?? []);
    }
  };
  walk(nodes);
  return acc;
}

const MISSING_COUNT = "–";
const MISSING_TIME = "—";

export interface OverviewStatusInput {
  language: ProjectLanguage;
  summary: OutlineSummary | null;
  entityTotals: Partial<Record<EntityType, number>> | null;
}

export function overviewStatusItems(input: OverviewStatusInput): string[] {
  const { language, summary, entityTotals } = input;
  const items = [language === "zh" ? "中文" : "English"];
  items.push(`卷 ${summary?.volumes ?? MISSING_COUNT}`);
  items.push(`章 ${summary?.chapters ?? MISSING_COUNT}`);
  items.push(`场 ${summary?.scenes ?? MISSING_COUNT}`);
  for (const type of OVERVIEW_ENTITY_ORDER) {
    items.push(`${ENTITY_TYPE_LABELS[type]} ${entityTotals?.[type] ?? MISSING_COUNT}`);
  }
  items.push(
    `最近更新 ${summary?.updatedAt ? formatRelativeTime(summary.updatedAt) : MISSING_TIME}`,
  );
  return items;
}

export const OVERVIEW_SESSION_LIMIT = 3;

export const OVERVIEW_SESSION_LINE_CHARS = 80;

export function sessionLineText(raw: string): string {
  return truncate(raw.replace(/\s+/g, " ").trim(), OVERVIEW_SESSION_LINE_CHARS);
}

export interface OverviewSessionItem {
  id: string;
  text: string;
  updatedAt: string;
}

export function recentSessionItems(
  sessions: readonly ChatSessionSummary[],
  limit = OVERVIEW_SESSION_LIMIT,
): OverviewSessionItem[] {
  return sessions.slice(0, limit).map((session) => ({
    id: session.id,
    text: sessionLineText(session.lastMessage),
    updatedAt: session.updatedAt,
  }));
}

export interface StoryFields {
  logline: string;
  premise: string;
  storyConcept: string;
}

export function storyPatch(baseline: StoryFields, draft: StoryFields): UpdateProjectConfigBody {
  const patch: UpdateProjectConfigBody = {};
  if (draft.logline !== baseline.logline) patch.logline = draft.logline;
  if (draft.premise !== baseline.premise) patch.premise = draft.premise;
  if (draft.storyConcept !== baseline.storyConcept) patch.story_concept = draft.storyConcept;
  return patch;
}

export function storyDraftDirty(baseline: StoryFields, draft: StoryFields): boolean {
  return Object.keys(storyPatch(baseline, draft)).length > 0;
}

export const STORY_LINE_CHARS = 40;

export const PREMISE_CLAMP_LINES = 4;

export const STORY_CONCEPT_CLAMP_LINES = 1;

export function storyNeedsExpand(text: string, maxLines: number): boolean {
  if (text === "") return false;
  if (text.split("\n").length > maxLines) return true;
  return Math.ceil(text.length / STORY_LINE_CHARS) > maxLines;
}

export interface OverviewChapterInfo {
  id: string;
  title: string;
  label: string;
  textLength: number;
}

function findChapterNode(nodes: readonly OutlineNode[], id: string): OutlineChapter | null {
  for (const node of nodes) {
    if (node.deleted === true) continue;
    if (node.type === "chapter") {
      if (node.id === id) return node;
      continue;
    }
    if (node.type === "volume") {
      const found = findChapterNode(node.children ?? [], id);
      if (found !== null) return found;
    }
  }
  return null;
}

function chapterLabelOf(outline: OutlineTree, chapterId: string): string {
  return (
    numberVisibleOutline(outline).chapters.find((chapter) => chapter.chapterId === chapterId)
      ?.chapterLabel ?? ""
  );
}

export function continueWritingInfo(
  outline: OutlineTree | null,
  lastOpenedId: string | null,
): OverviewChapterInfo | null {
  const targetId = resolveWritingTarget(outline, lastOpenedId);
  if (outline === null || targetId === null) return null;
  const chapter = findChapterNode(outline.children, targetId);
  if (chapter === null) return null;
  return {
    id: chapter.id,
    title: chapter.title,
    label: chapterLabelOf(outline, chapter.id),
    textLength: chapter.metadata?.textLength ?? 0,
  };
}

export function readingProgressInfo(
  outline: OutlineTree | null,
  currentPositionId: string | null,
): { id: string; label: string } | null {
  if (currentPositionId === null || currentPositionId === "") return null;
  const label = outline === null ? "" : chapterLabelOf(outline, currentPositionId);
  return { id: currentPositionId, label: label === "" ? currentPositionId : label };
}
