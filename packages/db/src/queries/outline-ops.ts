import type { OutlineFileNode, OutlineFileTree, OutlineNodeType } from "@whispering233/ai-editor-shared";
import { generateOutlineNodeId } from "@whispering233/ai-editor-shared";
import {
  findOutlineNode,
  getOutlinePathIds,
  readOutlineFile,
  writeOutlineFile,
} from "../storage/outline.js";

export type OutlineErrorCode =
  | "NODE_NOT_FOUND"
  | "PARENT_NOT_FOUND"
  | "INVALID_HIERARCHY"
  | "OUTLINE_ANCESTOR_DELETED";

export class OutlineError extends Error {
  readonly code: OutlineErrorCode;
  constructor(code: OutlineErrorCode, message: string) {
    super(message);
    this.name = "OutlineError";
    this.code = code;
  }
}

function childrenOf(node: OutlineFileTree | OutlineFileNode): OutlineFileNode[] | undefined {
  return (node as { children?: OutlineFileNode[] }).children;
}

export function assertCanHold(parentType: "root" | OutlineNodeType, childType: OutlineNodeType): void {
  const ok =
    (parentType === "root" && childType === "volume") ||
    (parentType === "volume" && childType === "chapter") ||
    (parentType === "chapter" && childType === "scene");
  if (!ok) {
    throw new OutlineError(
      "INVALID_HIERARCHY",
      `层级非法（严格三层）: ${childType} 不能挂在 ${parentType} 下`,
    );
  }
}

export function createOutlineNode(
  dir: string,
  input: {
    type: Exclude<OutlineNodeType, "root">;
    title: string;
    parentId: string;
    summary?: string;
    data?: Record<string, unknown>;
    updatedAt: string;
  },
): OutlineFileNode {
  const tree = readOutlineFile(dir);
  const parent = input.parentId === "root" ? tree : findOutlineNode(tree, input.parentId);
  if (parent === undefined) {
    throw new OutlineError("PARENT_NOT_FOUND", `父节点不存在: ${input.parentId}`);
  }
  assertCanHold(parent.type, input.type);

  const node = {
    id: generateOutlineNodeId(input.type),
    type: input.type,
    title: input.title,
    updated_at: input.updatedAt,
    ...(input.summary !== undefined ? { summary: input.summary } : {}),
    ...(input.data !== undefined ? { data: input.data } : {}),
    ...(input.type !== "scene" ? { children: [] } : {}),
  } as OutlineFileNode;
  const kids = childrenOf(parent);
  if (kids === undefined) {
    throw new OutlineError("INVALID_HIERARCHY", `父节点是叶子（scene），无法挂子节点: ${input.parentId}`);
  }
  kids.push(node);
  if (parent !== tree) {
    (parent as OutlineFileNode).updated_at = input.updatedAt;
  }
  writeOutlineFile(dir, tree);
  return node;
}

export function updateOutlineNodeInfo(
  dir: string,
  nodeId: string,
  patch: { title?: string; summary?: string; data?: Record<string, unknown> },
  updatedAt: string,
): void {
  const tree = readOutlineFile(dir);
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    throw new OutlineError("NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  if (patch.title !== undefined) node.title = patch.title;
  if (patch.summary !== undefined) node.summary = patch.summary;
  if (patch.data !== undefined) {
    node.data = { ...(node.data ?? {}), ...patch.data };
  }
  node.updated_at = updatedAt;
  writeOutlineFile(dir, tree);
}

function findParentOf(tree: OutlineFileTree, nodeId: string): OutlineFileTree | OutlineFileNode | undefined {
  for (const child of tree.children) {
    if (child.id === nodeId) return tree;
    const found = findParentRecursive(child, nodeId);
    if (found !== undefined) return found;
  }
  return undefined;
}

function findParentRecursive(
  node: OutlineFileNode,
  nodeId: string,
): OutlineFileNode | undefined {
  for (const child of childrenOf(node) ?? []) {
    if (child.id === nodeId) return node;
    const found = findParentRecursive(child, nodeId);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function moveOutlineNode(
  dir: string,
  nodeId: string,
  input: { parentId: string; order: number },
  updatedAt: string,
): { previousParentId: string; newParentId: string } {
  const tree = readOutlineFile(dir);
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    throw new OutlineError("NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  const prevParent = findParentOf(tree, nodeId);
  if (prevParent === undefined) {
    throw new OutlineError("NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  const newParent = input.parentId === "root" ? tree : findOutlineNode(tree, input.parentId);
  if (newParent === undefined) {
    throw new OutlineError("PARENT_NOT_FOUND", `父节点不存在: ${input.parentId}`);
  }
  assertCanHold(newParent.type, node.type);

  const prevKids = childrenOf(prevParent);
  const idx = prevKids?.indexOf(node) ?? -1;
  if (idx < 0) {
    throw new OutlineError("NODE_NOT_FOUND", `大纲节点不在父节点 children 中: ${nodeId}`);
  }
  prevKids!.splice(idx, 1);

  const newKids = childrenOf(newParent);
  if (newKids === undefined) {
    throw new OutlineError("INVALID_HIERARCHY", `新父节点是叶子（scene）: ${input.parentId}`);
  }
  const order = Math.max(0, Math.min(Math.trunc(input.order), newKids.length));
  newKids.splice(order, 0, node);

  if (prevParent !== tree) {
    (prevParent as OutlineFileNode).updated_at = updatedAt;
  }
  if (newParent !== prevParent && newParent !== tree) {
    (newParent as OutlineFileNode).updated_at = updatedAt;
  }
  writeOutlineFile(dir, tree);
  return {
    previousParentId: prevParent.type === "root" ? "root" : prevParent.id,
    newParentId: newParent.type === "root" ? "root" : newParent.id,
  };
}

function softDeleteSubtree(node: OutlineFileNode, deletedAt: string): number {
  let count = 0;
  for (const child of childrenOf(node) ?? []) {
    count += 1 + softDeleteSubtree(child, deletedAt);
    child.deleted = true;
    child.deleted_at = deletedAt;
    child.updated_at = deletedAt;
  }
  return count;
}

export function deleteOutlineNode(dir: string, nodeId: string, updatedAt: string): { children: number } {
  const tree = readOutlineFile(dir);
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    throw new OutlineError("NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  const children = softDeleteSubtree(node, updatedAt);
  node.deleted = true;
  node.deleted_at = updatedAt;
  node.updated_at = updatedAt;
  writeOutlineFile(dir, tree);
  return { children };
}

function restoreSubtree(node: OutlineFileNode, updatedAt: string): number {
  let count = 0;
  for (const child of childrenOf(node) ?? []) {
    count += 1 + restoreSubtree(child, updatedAt);
    delete child.deleted;
    delete child.deleted_at;
    child.updated_at = updatedAt;
  }
  return count;
}

export function restoreOutlineNode(dir: string, nodeId: string, updatedAt: string): { children: number } {
  const tree = readOutlineFile(dir);
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    throw new OutlineError("NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  const path = getOutlinePathIds(tree, nodeId);
  for (const ancestorId of path.slice(1, -1)) {
    const ancestor = findOutlineNode(tree, ancestorId);
    if (ancestor?.deleted === true) {
      throw new OutlineError(
        "OUTLINE_ANCESTOR_DELETED",
        `存在软删祖先 ${ancestorId}，请先还原祖先再还原本节点`,
      );
    }
  }
  const children = restoreSubtree(node, updatedAt);
  delete node.deleted;
  delete node.deleted_at;
  node.updated_at = updatedAt;
  writeOutlineFile(dir, tree);
  return { children };
}

export function purgeOutlineNode(dir: string, nodeId: string): void {
  const tree = readOutlineFile(dir);
  const parent = findParentOf(tree, nodeId);
  if (parent === undefined) {
    throw new OutlineError("NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  const kids = childrenOf(parent)!;
  const idx = kids.findIndex((n) => n.id === nodeId);
  if (idx < 0) {
    throw new OutlineError("NODE_NOT_FOUND", `大纲节点不在父节点 children 中: ${nodeId}`);
  }
  kids.splice(idx, 1);
  writeOutlineFile(dir, tree);
}

function countSubtreeNodes(node: OutlineFileNode): number {
  let count = 1;
  for (const child of childrenOf(node) ?? []) count += countSubtreeNodes(child);
  return count;
}

export function purgeOutlineNodes(dir: string, nodeIds: readonly string[]): number {
  const targets = new Set(nodeIds);
  if (targets.size === 0) return 0;
  const tree = readOutlineFile(dir);
  let removed = 0;
  const prune = (nodes: OutlineFileNode[]): void => {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const node = nodes[i];
      if (targets.has(node.id)) {
        removed += countSubtreeNodes(node);
        nodes.splice(i, 1);
        continue;
      }
      const kids = childrenOf(node);
      if (kids !== undefined) prune(kids);
    }
  };
  prune(tree.children);
  if (removed === 0) return 0;
  writeOutlineFile(dir, tree);
  return removed;
}

export interface DeletedOutlineNodeInfo {
  id: string;
  type: Exclude<OutlineNodeType, "root">;
  title: string;
  deleted_at: string;
}

export function listDeletedNodes(dir: string): DeletedOutlineNodeInfo[] {
  const tree = readOutlineFile(dir);
  const out: DeletedOutlineNodeInfo[] = [];
  const visit = (node: OutlineFileNode): void => {
    if (node.deleted === true && node.deleted_at !== undefined) {
      out.push({ id: node.id, type: node.type, title: node.title, deleted_at: node.deleted_at });
    }
    for (const child of childrenOf(node) ?? []) visit(child);
  };
  for (const child of tree.children) visit(child);
  return out.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
}

export interface ChapterOrderInfo {
  chapterId: string;
  chapterNumber: number;
}

export function deriveChapterOrder(dir: string): ChapterOrderInfo[] {
  return deriveChapterOrderFromTree(readOutlineFile(dir));
}

export function deriveChapterOrderFromTree(tree: OutlineFileTree): ChapterOrderInfo[] {
  const result: ChapterOrderInfo[] = [];
  let number = 0;
  for (const child of tree.children) {
    if (child.type === "chapter") {
      result.push({ chapterId: child.id, chapterNumber: ++number });
    } else {
      for (const ch of childrenOf(child) ?? []) {
        result.push({ chapterId: ch.id, chapterNumber: ++number });
      }
    }
  }
  return result;
}

export function getChapterNumber(
  dir: string,
  nodeId: string,
): { chapterId: string; chapterNumber: number } | null {
  const tree = readOutlineFile(dir);
  let path: string[];
  try {
    path = getOutlinePathIds(tree, nodeId);
  } catch {
    return null;
  }
  const chapterId = [...path].reverse().find((id) => findOutlineNode(tree, id)?.type === "chapter");
  if (chapterId === undefined) return null;
  const order = deriveChapterOrder(dir).find((c) => c.chapterId === chapterId);
  return order ?? null;
}
