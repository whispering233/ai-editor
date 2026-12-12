import type { OutlineChapter, OutlineNode, OutlineTree } from "@whispering233/ai-editor-shared";
import { numberVisibleOutline } from "@whispering233/ai-editor-shared";
import type { OutlineNodeType } from "./api";
import { outlineTagsFromData } from "./outline-tags";

export const ROOT_NODE_ID = "root";

export interface ParentOption {
  id: string;
  label: string;
  depth: number;
}

export const ROOT_PARENT_OPTION: ParentOption = { id: ROOT_NODE_ID, label: "（根）", depth: 0 };

type TreeNode = OutlineNode & { children?: TreeNode[] };

export function parentOptionsForType(nodes: OutlineNode[], type: OutlineNodeType): ParentOption[] {
  if (type === "volume") return [ROOT_PARENT_OPTION];
  const options: ParentOption[] = [];
  const collect = (children: TreeNode[], depth: number): void => {
    for (const node of children) {
      if (type === "chapter" && node.type === "volume") {
        options.push({ id: node.id, label: node.title, depth });
      } else if (type === "scene" && node.type === "chapter") {
        options.push({ id: node.id, label: node.title, depth });
      }
      if (node.children) collect(node.children, depth + 1);
    }
  };
  collect(nodes as TreeNode[], 1);
  return options;
}

export function findNode(nodes: OutlineNode[], nodeId: string): OutlineNode | null {
  for (const n of nodes) {
    if (n.id === nodeId) return n;
    if (n.type !== "scene" && n.children) {
      const found = findNode(n.children, nodeId);
      if (found) return found;
    }
  }
  return null;
}

export function findNodePath(
  nodes: OutlineNode[],
  nodeId: string,
  path: string[] = [],
): string[] | null {
  for (const n of nodes) {
    const next = [...path, n.id];
    if (n.id === nodeId) return next;
    if (n.type !== "scene" && n.children) {
      const found = findNodePath(n.children, nodeId, next);
      if (found) return found;
    }
  }
  return null;
}

export interface FlatNodeOption {
  id: string;
  label: string;
  depth: number;
}

export function flattenTree(
  nodes: OutlineNode[],
  depth = 0,
  acc: FlatNodeOption[] = [],
): FlatNodeOption[] {
  for (const n of nodes) {
    acc.push({ id: n.id, label: n.title, depth });
    if (n.type !== "scene" && n.children) flattenTree(n.children, depth + 1, acc);
  }
  return acc;
}

export const OUTLINE_AUTO_COLLAPSE_NODE_LIMIT = 300;

export function initialCollapsedNodes(tree: OutlineTree | null): Set<string> {
  if (tree === null) return new Set();
  if (flattenTree(tree.children).length <= OUTLINE_AUTO_COLLAPSE_NODE_LIMIT) return new Set();
  return new Set(tree.children.filter((node) => node.type === "volume").map((node) => node.id));
}

export function isDescendant(nodes: OutlineNode[], nodeId: string, targetId: string): boolean {
  const node = findNode(nodes, nodeId);
  if (!node) return false;
  const search = (n: OutlineNode): boolean => {
    if (n.id === targetId) return true;
    if (n.type !== "scene" && n.children) {
      return n.children.some((c) => search(c));
    }
    return false;
  };
  return search(node);
}

export function deleteInvalidatesSelection(
  nodes: OutlineNode[],
  deletedId: string,
  selectedId: string,
): boolean {
  const path = findNodePath(nodes, selectedId);
  return path !== null && path.includes(deletedId);
}

export function canMoveTo(
  node: OutlineNode,
  targetParentId: string,
  nodes: OutlineNode[],
): boolean {
  if (targetParentId === node.id) return false;
  if (isDescendant(nodes, node.id, targetParentId)) return false;
  return parentOptionsForType(nodes, node.type).some((o) => o.id === targetParentId);
}

export function shouldCommitTitle(original: string, value: string): boolean {
  const v = value.trim();
  return v !== "" && v !== original.trim();
}

export function shouldCommitSummary(original: string | undefined, value: string): boolean {
  return value.trim() !== (original ?? "").trim();
}

export function editFailureRecovery(code: string | null): "abandon" | "restore" {
  return code === "OUTLINE_NODE_NOT_FOUND" ? "abandon" : "restore";
}

export function findNodeChildren(nodes: OutlineNode[], nodeId: string): OutlineNode[] | null {
  if (nodeId === ROOT_NODE_ID) return nodes;
  const search = (children: TreeNode[]): OutlineNode[] | null => {
    for (const node of children) {
      if (node.id === nodeId) return node.children ?? [];
      if (node.children) {
        const found = search(node.children);
        if (found) return found;
      }
    }
    return null;
  };
  return search(nodes as TreeNode[]);
}

export type DragTarget =
  | { kind: "before"; nodeId: string }
  | { kind: "after"; nodeId: string }
  | { kind: "inside"; nodeId: string }
  | { kind: "root-end" }
  | null;

export type DropInsert =
  { kind: "before"; nodeId: string } | { kind: "after"; nodeId: string } | { kind: "end" };

export function dropInsertOrder(
  children: OutlineNode[],
  insert: DropInsert,
  excludeId?: string,
): number {
  const siblings = excludeId === undefined ? children : children.filter((n) => n.id !== excludeId);
  if (insert.kind === "end") return siblings.length;
  const idx = siblings.findIndex((n) => n.id === insert.nodeId);
  if (idx === -1) return siblings.length;
  return insert.kind === "before" ? idx : idx + 1;
}

export function sameDragTarget(a: DragTarget, b: DragTarget): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "root-end" || b.kind === "root-end") return a.kind === b.kind;
  return a.kind === b.kind && a.nodeId === b.nodeId;
}

export function findParentIdOf(nodes: OutlineNode[], nodeId: string): string | null {
  const search = (children: TreeNode[], parentId: string): string | null => {
    for (const node of children) {
      if (node.id === nodeId) return parentId;
      if (node.children) {
        const found = search(node.children, node.id);
        if (found !== null) return found;
      }
    }
    return null;
  };
  return search(nodes as TreeNode[], ROOT_NODE_ID);
}

export function findNodePosition(
  nodes: OutlineNode[],
  nodeId: string,
): { parentId: string; index: number } | null {
  const parentId = findParentIdOf(nodes, nodeId);
  if (parentId === null) return null;
  const children = findNodeChildren(nodes, parentId) ?? [];
  const index = children.findIndex((n) => n.id === nodeId);
  return index === -1 ? null : { parentId, index };
}

export interface DropPlan {
  parentId: string;
  insert: DropInsert;
  target: NonNullable<DragTarget>;
}

export function resolveDropPlan(
  nodes: OutlineNode[],
  dragNodeId: string,
  targetNodeId: string,
  side: "before" | "after",
): DropPlan | null {
  const dragNode = findNode(nodes, dragNodeId);
  if (dragNode === null) return null;
  const parentId = findParentIdOf(nodes, targetNodeId);
  if (parentId !== null && canMoveTo(dragNode, parentId, nodes)) {
    return {
      parentId,
      insert: { kind: side, nodeId: targetNodeId },
      target: { kind: side, nodeId: targetNodeId },
    };
  }
  const targetNode = findNode(nodes, targetNodeId);
  if (targetNode !== null && canMoveTo(dragNode, targetNode.id, nodes)) {
    return {
      parentId: targetNode.id,
      insert: { kind: "end" },
      target: { kind: "inside", nodeId: targetNode.id },
    };
  }
  return null;
}

export function isNoopDrop(
  nodes: OutlineNode[],
  dragNodeId: string,
  targetParentId: string,
  order: number,
): boolean {
  const pos = findNodePosition(nodes, dragNodeId);
  if (pos === null || pos.parentId !== targetParentId) return false;
  return order === pos.index;
}

export function chapterNodeOptions(tree: OutlineTree | null): FlatNodeOption[] {
  const out: FlatNodeOption[] = [];
  const visit = (nodes: readonly OutlineNode[], depth: number): void => {
    for (const node of nodes) {
      if (node.deleted === true) continue;
      if (node.type === "chapter") out.push({ id: node.id, label: node.title, depth });
      if (node.type !== "scene" && node.children) visit(node.children, depth + 1);
    }
  };
  visit(tree?.children ?? [], 0);
  return out;
}

export interface VolumeOption {
  id: string;
  label: string;
  title: string;
  chapterCount: number;
}

export function visibleVolumeOptions(tree: OutlineTree | null): VolumeOption[] {
  const labels = numberOutline(tree).labels;
  const out: VolumeOption[] = [];
  for (const node of tree?.children ?? []) {
    if (node.deleted === true || node.type !== "volume") continue;
    const label = labels.get(node.id);
    if (label === undefined) continue;
    out.push({
      id: node.id,
      label,
      title: node.title,
      chapterCount: (node.children ?? []).filter((chapter) => chapter.deleted !== true).length,
    });
  }
  return out;
}

export function volumeChapterOptions(tree: OutlineTree | null): { id: string; label: string }[] {
  return numberOutline(tree)
    .chapterRows.filter((row) => row.volumeId !== ROOT_NODE_ID)
    .map((row) => ({ id: row.chapter.id, label: `${row.chapterLabel} ${row.chapter.title}`.trim() }));
}

export function chapterNodeExists(tree: OutlineTree | null, nodeId: string): boolean {
  return chapterNodeOptions(tree).some((o) => o.id === nodeId);
}

export interface OutlineChapterRow {
  chapter: OutlineChapter;
  volumeId: string;
  volumeLabel: string;
  chapterLabel: string;
}

export interface OutlineNumbering {
  labels: Map<string, string>;
  chapterRows: OutlineChapterRow[];
}

export function numberOutline(tree: OutlineTree | null): OutlineNumbering {
  const { volumes, chapters } = numberVisibleOutline(tree);
  const labels = new Map<string, string>();
  for (const volume of volumes) labels.set(volume.volumeId, volume.volumeLabel);
  const chapterRows: OutlineChapterRow[] = [];
  for (const chapter of chapters) {
    const node = findNode(tree?.children ?? [], chapter.chapterId);
    if (node === null || node.type !== "chapter") continue;
    labels.set(node.id, chapter.chapterLabel);
    chapterRows.push({
      chapter: node,
      volumeId: chapter.volumeId === "" ? ROOT_NODE_ID : chapter.volumeId,
      volumeLabel: chapter.volumeLabel,
      chapterLabel: chapter.chapterLabel,
    });
  }
  return { labels, chapterRows };
}

export interface OutlineFilter {
  statuses: string[];
  tags: string[];
}

export const EMPTY_OUTLINE_FILTER: OutlineFilter = { statuses: [], tags: [] };

export function isOutlineFilterActive(filter: OutlineFilter): boolean {
  return filter.statuses.length > 0 || filter.tags.length > 0;
}

export function toggleFilterValue(values: readonly string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((candidate) => candidate !== value)
    : [...values, value];
}

function matchesOutlineFilter(node: OutlineNode, filter: OutlineFilter): boolean {
  if (filter.statuses.length > 0) {
    if (node.type !== "chapter") return false;
    const raw = node.data?.status;
    const status = typeof raw === "string" ? raw : "draft";
    if (!filter.statuses.includes(status)) return false;
  }
  if (filter.tags.length > 0) {
    if (node.type === "volume") return false;
    const tags = outlineTagsFromData(node.data);
    if (!tags.some((tag) => filter.tags.includes(tag))) return false;
  }
  return true;
}

export function filterOutlineNodes(
  nodes: readonly OutlineNode[],
  filter: OutlineFilter,
): OutlineNode[] {
  if (!isOutlineFilterActive(filter)) return nodes as OutlineNode[];
  const kept: OutlineNode[] = [];
  for (const node of nodes) {
    if (node.deleted === true) continue;
    const children = node.type === "scene" ? [] : filterOutlineNodes(node.children ?? [], filter);
    if (children.length === 0 && !matchesOutlineFilter(node, filter)) continue;
    kept.push(node.type === "scene" ? node : ({ ...node, children } as OutlineNode));
  }
  return kept;
}
