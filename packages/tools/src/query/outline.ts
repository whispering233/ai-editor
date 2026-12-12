import { deriveChapterOrder, findOutlineNode, getDocumentTextLengths, getOutlinePathIds, readOutlineFile } from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import { mapOutlineFileToTree, OUTLINE_STATUS, stripDeletedNodes } from "@whispering233/ai-editor-shared";
import type { OutlineFileChapter, OutlineFileTree, OutlineNode, OutlineStatus, OutlineTree } from "@whispering233/ai-editor-shared";
import type { Db } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import type { GetOutlineArgs, GetOutlinePathArgs, SearchOutlineArgs } from "../schemas/index.js";

export type OutlineDepth = 1 | 2 | 3;

export interface OutlineVolumeStats {
  chapterCount: number;
  charCount: number;
  draftCount: number;
  finalCount: number;
}

export interface OutlineViewNode {
  id: string;
  type: OutlineNode["type"];
  title: string;
  summary?: string;
  data?: Record<string, unknown>;
  stats?: OutlineVolumeStats;
  children?: OutlineViewNode[];
}

export interface OutlineViewTree {
  id: "root";
  type: "root";
  schemaVersion: number;
  children: OutlineViewNode[];
}

function chapterStatusOf(node: OutlineNode): string {
  const status = node.data?.["status"];
  return typeof status === "string" && (OUTLINE_STATUS as readonly string[]).includes(status) ? status : "draft";
}

function volumeStats(chapters: readonly OutlineNode[], textLengths: Map<string, number>): OutlineVolumeStats {
  let charCount = 0;
  let draftCount = 0;
  let finalCount = 0;
  for (const chapter of chapters) {
    charCount += textLengths.get(chapter.id) ?? 0;
    const status = chapterStatusOf(chapter);
    if (status === "draft") draftCount++;
    else if (status === "final") finalCount++;
  }
  return { chapterCount: chapters.length, charCount, draftCount, finalCount };
}

function attachVolumeStats(db: Db, tree: OutlineTree, nodes: OutlineViewNode[]): void {
  const chaptersOf = new Map<string, OutlineNode[]>();
  for (const child of tree.children) {
    if (child.type === "volume") chaptersOf.set(child.id, child.children ?? []);
  }
  const textLengths = getDocumentTextLengths(db, "chapter", [...chaptersOf.values()].flat().map((chapter) => chapter.id));
  for (const node of nodes) {
    const chapters = chaptersOf.get(node.id);
    if (chapters !== undefined) node.stats = volumeStats(chapters, textLengths);
  }
}

function projectNode(node: OutlineNode, levelsLeft: OutlineDepth): OutlineViewNode {
  const out: OutlineViewNode = { id: node.id, type: node.type, title: node.title };
  if (node.summary !== undefined) out.summary = node.summary;
  if (node.data !== undefined) out.data = node.data;
  const children = (node as { children?: OutlineNode[] }).children;
  if (levelsLeft > 1 && children !== undefined) {
    out.children = children.map((child) => projectNode(child, (levelsLeft - 1) as OutlineDepth));
  }
  return out;
}

export function runGetOutline(ctx: ToolContext, args: GetOutlineArgs = {}): OutlineViewTree {
  const depth = args.depth ?? 1;
  const fileTree = readOutlineFile(ctx.outlineDir);
  const visible = stripDeletedNodes(fileTree.children);
  let scoped: typeof visible = visible;
  if (args.volume_id !== undefined) {
    const volume = visible.find((node) => node.id === args.volume_id && node.type === "volume");
    if (volume === undefined) throw new Error(`卷不存在：${args.volume_id}`);
    scoped = [volume];
  }
  const tree = mapOutlineFileToTree({ ...fileTree, children: scoped });
  const view: OutlineViewTree = {
    id: "root",
    type: "root",
    schemaVersion: tree.schemaVersion,
    children: tree.children.map((node) => projectNode(node, depth)),
  };
  if (depth === 1) attachVolumeStats(ctx.db, tree, view.children);
  return view;
}

export function runGetOutlinePath(ctx: ToolContext, args: GetOutlinePathArgs): string[] | null {
  const tree = readOutlineFile(ctx.outlineDir);
  let path: string[];
  try {
    path = getOutlinePathIds(tree, args.node_id);
  } catch {
    return null;
  }
  for (const nodeId of path) {
    if (nodeId === "root") continue;
    const node = findOutlineNode(tree, nodeId);
    if (!isVisibleNode(node)) return null;
  }
  return path;
}

export const MAX_OUTLINE_SEARCH_LIMIT = 50;

export const OUTLINE_SEARCH_SNIPPET_CHARS = 30;

export interface OutlineSearchItem {
  id: string;
  title: string;
  chapterNumber: number;
  volumeId: string;
  volumeTitle: string;
  status: OutlineStatus;
  tags: string[];
  snippet: string;
}

export interface SearchOutlineResult {
  items: OutlineSearchItem[];
  total: number;
  truncated?: boolean;
  next_offset?: number;
}

interface VisibleChapter {
  node: OutlineFileChapter;
  volumeId: string;
  volumeTitle: string;
}

function indexVisibleChapters(tree: OutlineFileTree): Map<string, VisibleChapter> {
  const index = new Map<string, VisibleChapter>();
  for (const child of tree.children) {
    if (child.deleted === true) continue;
    if (child.type === "chapter") {
      index.set(child.id, { node: child, volumeId: "", volumeTitle: "" });
      continue;
    }
    for (const chapter of child.children ?? []) {
      if (chapter.type !== "chapter" || chapter.deleted === true) continue;
      index.set(chapter.id, { node: chapter, volumeId: child.id, volumeTitle: child.title });
    }
  }
  return index;
}

function chapterStatus(data: Record<string, unknown>): OutlineStatus {
  const raw = data.status;
  return typeof raw === "string" && (OUTLINE_STATUS as readonly string[]).includes(raw)
    ? (raw as OutlineStatus)
    : "draft";
}

function chapterTags(data: Record<string, unknown>): string[] {
  const raw = data.tags;
  return Array.isArray(raw) ? raw.filter((tag): tag is string => typeof tag === "string" && tag !== "") : [];
}

function snippetOf(text: string, query: string): string {
  const hit = query === "" ? 0 : text.toLowerCase().indexOf(query.toLowerCase());
  const from = Math.max(0, hit - OUTLINE_SEARCH_SNIPPET_CHARS);
  const to = Math.min(text.length, hit + query.length + OUTLINE_SEARCH_SNIPPET_CHARS);
  return `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
}

export function runSearchOutline(ctx: ToolContext, args: SearchOutlineArgs): SearchOutlineResult {
  const query = args.query?.trim() ?? "";
  const tags = (args.tags ?? []).filter((tag) => tag !== "");
  if (query === "" && args.status === undefined && tags.length === 0 && args.volume_id === undefined) {
    throw new Error(
      "search_outline 至少需要一个条件（query / status / tags / volume_id）——本工具不用于列出全书；看整体结构请用 get_outline",
    );
  }

  const index = indexVisibleChapters(readOutlineFile(ctx.outlineDir));
  const lowerQuery = query.toLowerCase();
  const matched: OutlineSearchItem[] = [];
  for (const { chapterId, chapterNumber } of deriveChapterOrder(ctx.outlineDir)) {
    const entry = index.get(chapterId);
    if (entry === undefined) continue;
    const data = entry.node.data ?? {};
    const status = chapterStatus(data);
    if (args.status !== undefined && status !== args.status) continue;
    const nodeTags = chapterTags(data);
    if (tags.length > 0 && !tags.every((tag) => nodeTags.includes(tag))) continue;
    if (args.volume_id !== undefined && entry.volumeId !== args.volume_id) continue;
    const summary = entry.node.summary ?? "";
    const resultSummary = typeof data.result_summary === "string" ? data.result_summary : "";
    const texts = [entry.node.title, summary, resultSummary];
    const hit =
      query === ""
        ? (texts.slice(1).find((text) => text !== "") ?? entry.node.title)
        : texts.find((text) => text.toLowerCase().includes(lowerQuery));
    if (hit === undefined) continue;
    matched.push({
      id: entry.node.id,
      title: entry.node.title,
      chapterNumber,
      volumeId: entry.volumeId,
      volumeTitle: entry.volumeTitle,
      status,
      tags: nodeTags,
      snippet: snippetOf(hit, query),
    });
  }

  const offset = Math.max(0, Math.trunc(args.offset ?? 0));
  const items = matched.slice(offset, offset + MAX_OUTLINE_SEARCH_LIMIT);
  const nextOffset = offset + items.length;
  return nextOffset < matched.length
    ? { items, total: matched.length, truncated: true, next_offset: nextOffset }
    : { items, total: matched.length };
}
