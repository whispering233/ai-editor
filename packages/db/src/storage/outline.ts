import { join } from "node:path";
import type { OutlineFileNode, OutlineFileNodeBase, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { SCHEMA_VERSION } from "../schema.js";
import { readTextFileOrNull, writeJsonAtomic } from "./atomic.js";

export const OUTLINE_FILE_NAME = "outline.json";

const EMPTY_TREE: OutlineFileTree = {
  id: "root",
  type: "root",
  schema_version: SCHEMA_VERSION,
  children: [],
};

export function readOutlineFile(dir: string): OutlineFileTree {
  const raw = readTextFileOrNull(join(dir, OUTLINE_FILE_NAME));
  if (raw === null) return { ...EMPTY_TREE, children: [] };
  const parsed: unknown = JSON.parse(raw);
  return validateOutlineFile(parsed);
}

function validateOutlineFile(parsed: unknown): OutlineFileTree {
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    (parsed as Record<string, unknown>).id !== "root" ||
    (parsed as Record<string, unknown>).type !== "root" ||
    typeof (parsed as Record<string, unknown>).schema_version !== "number" ||
    !Array.isArray((parsed as Record<string, unknown>).children)
  ) {
    throw new Error("outline.json 顶层结构不符（需 {id:\"root\", type:\"root\", schema_version, children[]}）");
  }
  return parsed as OutlineFileTree;
}

export function writeOutlineFile(dir: string, tree: OutlineFileTree): void {
  writeJsonAtomic(join(dir, OUTLINE_FILE_NAME), tree);
}

export function findOutlineNode(tree: OutlineFileTree, nodeId: string): OutlineFileNode | undefined {
  return findInChildren(tree.children, nodeId);
}

function findInChildren(nodes: readonly OutlineFileNode[], nodeId: string): OutlineFileNode | undefined {
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    const children = nodeChildren(node);
    if (children !== undefined) {
      const found = findInChildren(children, nodeId);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function nodeChildren(node: OutlineFileNode): readonly OutlineFileNode[] | undefined {
  return (node as { children?: readonly OutlineFileNode[] }).children;
}

export function touchOutlineNode(tree: OutlineFileTree, nodeId: string, updatedAt: string): void {
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    throw new Error(`touchOutlineNode: 大纲节点不存在 ${nodeId}`);
  }
  node.updated_at = updatedAt;
}

export type OutlineNodePatch = Partial<
  Pick<OutlineFileNodeBase, "title" | "summary" | "data" | "deleted" | "deleted_at">
>;

export function updateOutlineNode(
  tree: OutlineFileTree,
  nodeId: string,
  patch: OutlineNodePatch,
  updatedAt: string,
): OutlineFileNode {
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    throw new Error(`updateOutlineNode: 大纲节点不存在 ${nodeId}`);
  }
  Object.assign(node, patch);
  node.updated_at = updatedAt;
  return node;
}

export function getOutlinePathIds(tree: OutlineFileTree, nodeId: string): string[] {
  const path: string[] = [tree.id];
  if (findPath(tree.children, nodeId, path)) return path;
  throw new Error(`getOutlinePathIds: 大纲节点不存在 ${nodeId}`);
}

function findPath(nodes: readonly OutlineFileNode[], nodeId: string, path: string[]): boolean {
  for (const node of nodes) {
    path.push(node.id);
    if (node.id === nodeId) return true;
    const children = nodeChildren(node);
    if (children !== undefined && findPath(children, nodeId, path)) return true;
    path.pop();
  }
  return false;
}
