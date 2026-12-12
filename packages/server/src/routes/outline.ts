import { Hono } from "hono";
import type { Db } from "@whispering233/ai-editor-db";
import { cascadeSoftDeleteRelations, findOutlineNode, readOutlineFile } from "@whispering233/ai-editor-db";
import { countsOf, getDocumentTextLengths, getDocumentUpdatedAts, getOutlineNodeCounts } from "@whispering233/ai-editor-db";
import {
  createOutlineNode,
  deleteOutlineNode,
  moveOutlineNode,
  OutlineError,
  updateOutlineNodeInfo,
} from "@whispering233/ai-editor-db";
import type { OutlineFileNode, OutlineFileTree, OutlineNode, OutlineNodeType, OutlineTree } from "@whispering233/ai-editor-shared";
import { filterDeletedTree, mapOutlineFileToTree } from "@whispering233/ai-editor-shared";
import { nowIso } from "@whispering233/ai-editor-db";
import {
  outlineCreateReqSchema,
  outlineGetQuerySchema,
  outlineMoveReqSchema,
  outlineUpdateReqSchema,
  OUTLINE_NODE_DATA_SCHEMAS,
} from "@whispering233/ai-editor-shared/schemas";
import { outlineCreateResSchema, outlineDeleteResSchema, outlineMoveResSchema, outlineUpdateResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody, parseQuery } from "../json-body.js";
import { HttpError, okParsed, okShared } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";

export const outlineRoutes = new Hono();

function validateNodeData(type: Exclude<OutlineNodeType, "root">, data: Record<string, unknown>): void {
  const check = OUTLINE_NODE_DATA_SCHEMAS[type].safeParse(data);
  if (!check.success) {
    throw check.error;
  }
}

export function collectSubtreeIds(tree: OutlineFileTree, nodeId: string): string[] {
  const ids: string[] = [];
  const collectDescendants = (node: OutlineFileNode): void => {
    ids.push(node.id);
    for (const child of (node as { children?: OutlineFileNode[] }).children ?? []) collectDescendants(child);
  };
  const visit = (nodes: readonly OutlineFileNode[]): boolean => {
    for (const n of nodes) {
      if (n.id === nodeId) {
        collectDescendants(n);
        return true;
      }
      if (visit((n as { children?: OutlineFileNode[] }).children ?? [])) return true;
    }
    return false;
  };
  if (visit(tree.children)) return ids;
  throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
}

outlineRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const query = parseQuery(c, outlineGetQuerySchema);
  const tree = readOutlineFile(project.root);
  const apiTree = mapOutlineFileToTree(filterDeletedTree(tree));
  if (query.with_metadata === true) {
    attachMetadata(apiTree, project.db);
  }
  return c.json(okShared<OutlineTree>(apiTree));
});

function attachMetadata(tree: OutlineTree, db: Db): void {
  const nodeIds: string[] = [];
  const chapterIds: string[] = [];
  const collect = (node: OutlineNode): void => {
    nodeIds.push(node.id);
    if (node.type === "chapter") chapterIds.push(node.id);
    for (const child of (node as { children?: OutlineNode[] }).children ?? []) collect(child);
  };
  for (const vol of tree.children) collect(vol);
  const counts = getOutlineNodeCounts(db, nodeIds);
  const textLengths = getDocumentTextLengths(db, "chapter", chapterIds);
  const documentUpdatedAts = getDocumentUpdatedAts(db, "chapter", chapterIds);
  const visit = (node: OutlineNode): void => {
    const c = countsOf(counts, node.id);
    const metadata: NonNullable<OutlineNode["metadata"]> = {
      hookCount: c.hookCount,
      charCount: c.charCount,
      deltaCount: c.deltaCount,
    };
    if (node.type === "chapter") {
      metadata.textLength = textLengths.get(node.id) ?? 0;
      const documentUpdatedAt = documentUpdatedAts.get(node.id);
      if (documentUpdatedAt !== undefined) metadata.documentUpdatedAt = documentUpdatedAt;
    }
    node.metadata = metadata;
    for (const child of (node as { children?: OutlineNode[] }).children ?? []) visit(child);
  };
  for (const vol of tree.children) visit(vol);
}

outlineRoutes.post("/", async (c) => {
  const project = requireCurrentProject();
  const body = await parseJsonBody(c, outlineCreateReqSchema);
  const { type, title, parent_id, summary, data } = body;
  if (data !== undefined) {
    validateNodeData(type, data);
  }
  let node: OutlineFileNode;
  try {
    node = createOutlineNode(project.root, { type, title, parentId: parent_id, summary, data, updatedAt: nowIso() });
  } catch (err) {
    throw mapOutlineError(err);
  }
  return okParsed(c, outlineCreateResSchema, {
      id: node.id,
      type: node.type,
      title: node.title,
      parentId: parent_id,
      updatedAt: node.updated_at,
    }, "create node", 201);
});

outlineRoutes.put("/:nodeId", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, outlineUpdateReqSchema);
  const nodeId = c.req.param("nodeId");
  if (data.data !== undefined) {
    const node = findOutlineNode(readOutlineFile(project.root), nodeId);
    if (node === undefined) {
      throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
    }
    validateNodeData(node.type, data.data);
  }
  try {
    updateOutlineNodeInfo(project.root, nodeId, data, nowIso());
  } catch (err) {
    throw mapOutlineError(err);
  }
  return okParsed(c, outlineUpdateResSchema, { updated: true as const }, "update node");
});

outlineRoutes.put("/:nodeId/move", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, outlineMoveReqSchema);
  let result: { previousParentId: string; newParentId: string };
  try {
    result = moveOutlineNode(
      project.root,
      c.req.param("nodeId"),
      { parentId: data.parent_id, order: data.order },
      nowIso(),
    );
  } catch (err) {
    throw mapOutlineError(err);
  }
  return okParsed(c, outlineMoveResSchema, { moved: true as const, ...result }, "move node");
});

outlineRoutes.delete("/:nodeId", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("nodeId");
  const tree = readOutlineFile(project.root);
  const subtreeIds = collectSubtreeIds(tree, nodeId);
  const deletedAt = nowIso();
  const { relations, deltas } = cascadeSoftDeleteRelations(project.db, subtreeIds, deletedAt);
  let children: number;
  try {
    children = deleteOutlineNode(project.root, nodeId, deletedAt).children;
  } catch (err) {
    throw mapOutlineError(err);
  }
  return okParsed(c, outlineDeleteResSchema, { deleted: true as const, cascaded: { children, relations, deltas } }, "delete node");
});

export function mapOutlineError(err: unknown): never {
  if (err instanceof OutlineError) {
    switch (err.code) {
      case "NODE_NOT_FOUND":
        throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", err.message);
      case "PARENT_NOT_FOUND":
        throw new HttpError(400, "OUTLINE_NODE_NOT_FOUND", err.message);
      case "INVALID_HIERARCHY":
        throw new HttpError(400, "VALIDATION_ERROR", err.message);
      case "OUTLINE_ANCESTOR_DELETED":
        throw new HttpError(409, "OUTLINE_ANCESTOR_DELETED", err.message);
    }
  }
  throw err instanceof Error ? err : new HttpError(500, "INTERNAL_ERROR", "大纲操作失败");
}
