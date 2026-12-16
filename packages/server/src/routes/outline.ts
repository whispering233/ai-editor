import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { type Db, cascadeSoftDeleteRelations, findOutlineNode, readOutlineFile, countsOf, getDocumentTextLengths, getDocumentUpdatedAts, getOutlineNodeCounts, createOutlineNode, deleteOutlineNode, moveOutlineNode, OutlineError, updateOutlineNodeInfo, nowIso, type OutlineErrorCode } from "@whispering233/ai-editor-db";
import { type OutlineFileNode, type OutlineFileTree, type OutlineNode, type OutlineNodeType, type OutlineTree, filterDeletedTree, mapOutlineFileToTree } from "@whispering233/ai-editor-shared";
import { outlineCreateReqSchema, outlineGetQuerySchema, outlineMoveReqSchema, outlineUpdateReqSchema, OUTLINE_NODE_DATA_SCHEMAS, outlineCreateResSchema, outlineDeleteResSchema, outlineMoveResSchema, outlineUpdateResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody, parseQuery } from "../json-body.js";
import { HttpError, okParsed, okShared, internalError, type ApiErrorCode } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";

export const outlineRoutes = new Hono();

function validateNodeData(type: Exclude<OutlineNodeType, "root">, data: Record<string, unknown>): void {
  const check = OUTLINE_NODE_DATA_SCHEMAS[type].safeParse(data);
  if (!check.success) {
    throw check.error;
  }
}

function requireOutlineNode(tree: OutlineFileTree, nodeId: string): OutlineFileNode {
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  return node;
}

export function collectSubtreeIds(tree: OutlineFileTree, nodeId: string): string[] {
  const ids: string[] = [];
  const collectDescendants = (node: OutlineFileNode): void => {
    ids.push(node.id);
    for (const child of (node as { children?: OutlineFileNode[] }).children ?? []) collectDescendants(child);
  };
  collectDescendants(requireOutlineNode(tree, nodeId));
  return ids;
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
  const node = withOutlineErrors(() =>
    createOutlineNode(project.root, { type, title, parentId: parent_id, summary, data, updatedAt: nowIso() }),
  );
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
    validateNodeData(requireOutlineNode(readOutlineFile(project.root), nodeId).type, data.data);
  }
  withOutlineErrors(() => updateOutlineNodeInfo(project.root, nodeId, data, nowIso()));
  return okParsed(c, outlineUpdateResSchema, { updated: true as const }, "update node");
});

outlineRoutes.put("/:nodeId/move", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, outlineMoveReqSchema);
  const result = withOutlineErrors(() =>
    moveOutlineNode(
      project.root,
      c.req.param("nodeId"),
      { parentId: data.parent_id, order: data.order },
      nowIso(),
    ),
  );
  return okParsed(c, outlineMoveResSchema, { moved: true as const, ...result }, "move node");
});

outlineRoutes.delete("/:nodeId", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("nodeId");
  const tree = readOutlineFile(project.root);
  const subtreeIds = collectSubtreeIds(tree, nodeId);
  const deletedAt = nowIso();
  const { relations, deltas } = cascadeSoftDeleteRelations(project.db, subtreeIds, deletedAt);
  const children = withOutlineErrors(() => deleteOutlineNode(project.root, nodeId, deletedAt).children);
  return okParsed(c, outlineDeleteResSchema, { deleted: true as const, cascaded: { children, relations, deltas } }, "delete node");
});

const OUTLINE_ERROR_MAP: Record<OutlineErrorCode, [ContentfulStatusCode, ApiErrorCode]> = {
  NODE_NOT_FOUND: [404, "OUTLINE_NODE_NOT_FOUND"],
  PARENT_NOT_FOUND: [400, "OUTLINE_NODE_NOT_FOUND"],
  INVALID_HIERARCHY: [400, "VALIDATION_ERROR"],
  OUTLINE_ANCESTOR_DELETED: [409, "OUTLINE_ANCESTOR_DELETED"],
};

export function mapOutlineError(err: unknown): never {
  if (err instanceof OutlineError) {
    const [status, code] = OUTLINE_ERROR_MAP[err.code];
    throw new HttpError(status, code, err.message);
  }
  throw err instanceof Error ? err : internalError("大纲操作失败");
}

export function withOutlineErrors<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw mapOutlineError(err);
  }
}
