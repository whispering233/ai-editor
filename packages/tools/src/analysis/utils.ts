import { deriveChapterOrderFromTree, findOutlineNode, readOutlineFile, readProjectFile } from "@whispering233/ai-editor-db";
import type { OutlineFileNode, OutlineFileTree, RelationRecord } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";

export class AbortedError extends Error {
  constructor(message = "工具执行已中止（aborted）") {
    super(message);
    this.name = "AbortError";
  }
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted === true) {
    throw new AbortedError();
  }
}

export function isEntityType(type: string): boolean {
  return type === "character" || type === "setting" || type === "location" || type === "hook";
}

export function buildEntityGraph(relations: readonly RelationRecord[]): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  const addEdge = (a: string, b: string): void => {
    if (a === b) return;
    let neighbors = graph.get(a);
    if (neighbors === undefined) {
      neighbors = new Set();
      graph.set(a, neighbors);
    }
    neighbors.add(b);
  };
  for (const r of relations) {
    if (!isEntityType(r.sourceType) || !isEntityType(r.targetType)) continue;
    addEdge(r.sourceId, r.targetId);
    addEdge(r.targetId, r.sourceId);
  }
  return graph;
}

export function intersectSets<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): T[] {
  const out: T[] = [];
  for (const v of a) {
    if (b.has(v)) out.push(v);
  }
  return out;
}

export interface ChapterIndex {
  chapterOf(nodeId: string): number | null;
  currentChapter: number | null;
}

export function buildChapterIndex(ctx: ToolContext): ChapterIndex {
  return buildChapterIndexFrom(readOutlineFile(ctx.outlineDir), readProjectFile(ctx.outlineDir)?.current_position ?? null);
}

export function buildChapterIndexFrom(tree: OutlineFileTree, currentPosition: string | null): ChapterIndex {
  const order = deriveChapterOrderFromTree(tree);
  const chapterNumbers = new Map(order.map((c) => [c.chapterId, c.chapterNumber]));
  const deletedNodeIds = new Set<string>();
  const parentOf = new Map<string, string>();
  const visit = (nodes: readonly OutlineFileNode[], parentId: string): void => {
    for (const node of nodes) {
      parentOf.set(node.id, parentId);
      if (node.deleted === true) deletedNodeIds.add(node.id);
      const children = (node as { children?: readonly OutlineFileNode[] }).children;
      if (children !== undefined) visit(children, node.id);
    }
  };
  visit(tree.children, "root");

  const chapterOf = (nodeId: string): number | null => {
    if (deletedNodeIds.has(nodeId)) return null;
    const self = chapterNumbers.get(nodeId);
    if (self !== undefined) return self;
    let cur: string | undefined = nodeId;
    for (let depth = 0; depth < 4 && cur !== undefined; depth++) {
      cur = parentOf.get(cur);
      if (cur === undefined) return null;
      const n = chapterNumbers.get(cur);
      if (n !== undefined) return n;
    }
    return null;
  };

  let currentChapter: number | null = null;
  if (currentPosition !== null && currentPosition !== "") {
    currentChapter = chapterOf(currentPosition);
  }
  if (currentChapter === null) {
    for (let i = order.length - 1; i >= 0; i--) {
      if (deletedNodeIds.has(order[i].chapterId)) continue;
      currentChapter = order[i].chapterNumber;
      break;
    }
  }

  return { chapterOf, currentChapter };
}

export function outlineNodeName(tree: OutlineFileTree, nodeId: string): string {
  const node = findOutlineNode(tree, nodeId);
  return node === undefined ? nodeId : node.title;
}
