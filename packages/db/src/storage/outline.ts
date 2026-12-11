// @whispering233/ai-editor-db outline.json 存储模块（树形语义与节点字段约定见 docs/db/40-db-files.md 「outline.json 大纲树」）。
// 本模块只读写存储形态 OutlineFileTree（snake_case）；映射到 API 形态 = shared 的 mapOutlineFileToTree，不在这边做。

import { join } from "node:path";
import type { OutlineFileNode, OutlineFileNodeBase, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { SCHEMA_VERSION } from "../schema.js";
import { readTextFileOrNull, writeJsonAtomic } from "./atomic.js";

/** outline.json 文件名（项目根目录） */
export const OUTLINE_FILE_NAME = "outline.json";

/** 最小空树：文件缺失时的返回值（见 readOutlineFile 注释） */
const EMPTY_TREE: OutlineFileTree = {
  id: "root",
  type: "root",
  schema_version: SCHEMA_VERSION,
  children: [],
};

/** 读取 outline.json：**缺失 → 最小空树**（调用方不必分支）、**JSON 损坏 / 结构不符 → 抛错**（不静默重建：那会掩盖损坏并可能丢数据）。
 * schema_version 不在此校验（JSON 版本只管结构，重建判定以 `data.db` 的 `user_version` 为准）。 */
export function readOutlineFile(dir: string): OutlineFileTree {
  const raw = readTextFileOrNull(join(dir, OUTLINE_FILE_NAME));
  if (raw === null) return { ...EMPTY_TREE, children: [] };
  const parsed: unknown = JSON.parse(raw); // JSON 损坏抛 SyntaxError，不静默吞
  return validateOutlineFile(parsed);
}

/** 校验 outline.json 顶层结构（读时校验）：顶层必须是 { id:"root", type:"root", schema_version:number, children:[] }。
 * 节点级字段（title/updated_at 等）不逐一校验——文件格式演进由 schema_version 判定，此处只拦「完全不是大纲树」的脏数据。 */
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

/** 原子写 outline.json（流程见 `writeJsonAtomic`）：顶层 schema_version 与节点 updated_at 都由调用方定，本函数不隐式改树。 */
export function writeOutlineFile(dir: string, tree: OutlineFileTree): void {
  writeJsonAtomic(join(dir, OUTLINE_FILE_NAME), tree);
}

/**
 * 按 id 递归查找节点（卷/章/场景，不匹配 root 自身）。
 * @returns 找到的节点引用（修改它即修改树）；未找到返回 undefined
 */
export function findOutlineNode(tree: OutlineFileTree, nodeId: string): OutlineFileNode | undefined {
  return findInChildren(tree.children, nodeId);
}

/** 在节点数组内递归查找（children 可选，严格三层由 shared 类型约束） */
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

/** 取节点的 children（卷→章、章→场景；场景为叶子返回 undefined） */
function nodeChildren(node: OutlineFileNode): readonly OutlineFileNode[] | undefined {
  return (node as { children?: readonly OutlineFileNode[] }).children;
}

/** 更新节点版本戳（任何字段变更——含 children 重排、软删 / 还原——都刷新 updated_at，提案快照比对据此失效，见 docs/db/40-db-files.md 「outline.json 大纲树」）。
 * 只动 updated_at；节点不存在**抛错**（静默忽略会掩盖调用方 bug）。 */
export function touchOutlineNode(tree: OutlineFileTree, nodeId: string, updatedAt: string): void {
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    throw new Error(`touchOutlineNode: 大纲节点不存在 ${nodeId}`);
  }
  node.updated_at = updatedAt;
}

/** updateOutlineNode 可更新的节点字段（title/summary；data——与 title/summary 同等对待，patch 含 data 时整体替换，
 * 未传字段保留；data 的浅合并语义在 outline-ops.updateOutlineNodeInfo（与实体 updateEntity 同构）；软删字段） */
export type OutlineNodePatch = Partial<
  Pick<OutlineFileNodeBase, "title" | "summary" | "data" | "deleted" | "deleted_at">
>;

/** 更新节点字段并统一推进 `updated_at` 版本戳（就地改树、返回节点引用，调用方随后 `writeOutlineFile` 落盘）；children 重排等 patch 表达不了的变更用 `touchOutlineNode`；节点不存在抛错。 */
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

/** 根 → 目标节点的路径 id 列表（含 root 与目标节点自身）。供章节序现推、computeState 的 at_node → 进度章映射（章序
 * 前缀累积，getNodePathIds）使用。@throws 节点不存在时抛错（路径唯一是严格三层的推论，找不到即调用方 bug） */
export function getOutlinePathIds(tree: OutlineFileTree, nodeId: string): string[] {
  const path: string[] = [tree.id];
  if (findPath(tree.children, nodeId, path)) return path;
  throw new Error(`getOutlinePathIds: 大纲节点不存在 ${nodeId}`);
}

/** 递归找路径：命中返回 true 且 path 已包含完整路径；未命中回溯 */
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
