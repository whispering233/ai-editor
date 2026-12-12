import { Hono } from "hono";
import { cascadePurge, cascadeRestore, deleteAnnotationsByChapter, deleteDocumentsByOwner, deleteSnapshotsByOwner, findOutlineNode, getOutlinePathIds, readOutlineFile } from "@whispering233/ai-editor-db";
import { getEntityPurgeState, listDeletedEntities, listDeletedNodes, purgeEntity, purgeOutlineNode, purgeOutlineNodes, restoreEntity, restoreOutlineNode } from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import type { OutlineFileNode, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { trashClearResSchema, trashListResSchema, trashPurgeResSchema, trashRestoreEntityResSchema, trashRestoreNodeResSchema } from "@whispering233/ai-editor-shared/schemas";
import { nowIso } from "@whispering233/ai-editor-db";
import { HttpError, okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";
import { collectSubtreeIds, mapOutlineError } from "./outline.js";
import { parseTypeParam } from "./entity.js";

export const trashRoutes = new Hono();

trashRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const nodes = listDeletedNodes(project.root).map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    deletedAt: n.deleted_at,
  }));
  return okParsed(c, trashListResSchema, { entities: listDeletedEntities(project.db), nodes }, "trash list");
});

trashRoutes.post("/outline/:nodeId/restore", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("nodeId");
  const tree = readOutlineFile(project.root);
  const subtreeIds = collectSubtreeIds(tree, nodeId);
  const path = getOutlinePathIds(tree, nodeId);
  for (const ancestorId of path.slice(1, -1)) {
    const ancestor = findOutlineNode(tree, ancestorId);
    if (ancestor?.deleted === true) {
      throw new HttpError(409, "OUTLINE_ANCESTOR_DELETED", `存在软删祖先 ${ancestorId}，请先还原祖先再还原本节点`);
    }
  }
  const { relations, deltas } = cascadeRestore(project.db, subtreeIds);
  let restoredChildren: number;
  try {
    restoredChildren = restoreOutlineNode(project.root, nodeId, nowIso()).children;
  } catch (err) {
    throw mapOutlineError(err);
  }
  return okParsed(c, trashRestoreNodeResSchema, { restored: true as const, restoredChildren, restoredRelations: relations, restoredDeltas: deltas }, "restore node");
});

trashRoutes.delete("/outline/:nodeId", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("nodeId");
  const tree = readOutlineFile(project.root);
  const subtreeIds = collectSubtreeIds(tree, nodeId);
  if (!isSoftDeleted(tree, nodeId)) {
    throw new HttpError(400, "VALIDATION_ERROR", `节点未软删，purge 仅用于回收站清理: ${nodeId}`);
  }
  cascadePurge(project.db, subtreeIds);
  for (const id of subtreeIds) {
    deleteDocumentsByOwner(project.db, "chapter", id);
    deleteSnapshotsByOwner(project.db, "chapter", id);
    deleteAnnotationsByChapter(project.db, id);
  }
  purgeOutlineNode(project.root, nodeId);
  return okParsed(c, trashPurgeResSchema, { purged: true as const }, "purge node");
});

trashRoutes.post("/entity/:type/:id/restore", (c) => {
  const project = requireCurrentProject();
  const type = parseTypeParam(c.req.param("type"));
  const id = c.req.param("id");
  const result = restoreEntity(project.db, type, id);
  if (result === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在或未软删: ${id}`);
  }
  return okParsed(c, trashRestoreEntityResSchema, { restored: true as const, restoredRelations: result.restoredRelations, restoredDeltas: result.restoredDeltas }, "restore entity");
});

trashRoutes.delete("/entity/:type/:id", (c) => {
  const project = requireCurrentProject();
  const type = parseTypeParam(c.req.param("type"));
  const id = c.req.param("id");
  const purgeState = getEntityPurgeState(project.db, type, id);
  if (purgeState === "missing") {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${id}`);
  }
  if (purgeState === "active") {
    throw new HttpError(400, "VALIDATION_ERROR", `实体未软删，purge 仅用于回收站清理: ${id}`);
  }
  if (purgeEntity(project.db, type, id) === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${id}`);
  }
  if (type === "reference") {
    deleteDocumentsByOwner(project.db, "reference", id);
  }
  return okParsed(c, trashPurgeResSchema, { purged: true as const }, "purge entity");
});

function collectPurgeTargets(tree: OutlineFileTree): { topLevelIds: string[]; subtreeIds: string[] } {
  const topLevelIds: string[] = [];
  const subtreeIds: string[] = [];
  const kidsOf = (node: OutlineFileNode): OutlineFileNode[] =>
    (node as { children?: OutlineFileNode[] }).children ?? [];
  const collectSubtree = (node: OutlineFileNode): void => {
    subtreeIds.push(node.id);
    for (const child of kidsOf(node)) collectSubtree(child);
  };
  const visit = (nodes: readonly OutlineFileNode[]): void => {
    for (const node of nodes) {
      if (node.deleted === true) {
        topLevelIds.push(node.id);
        collectSubtree(node);
        continue;
      }
      visit(kidsOf(node));
    }
  };
  visit(tree.children);
  return { topLevelIds, subtreeIds };
}

trashRoutes.post("/clear", (c) => {
  const project = requireCurrentProject();
  const tree = readOutlineFile(project.root);
  const { topLevelIds, subtreeIds } = collectPurgeTargets(tree);
  if (subtreeIds.length > 0) {
    cascadePurge(project.db, subtreeIds);
    for (const id of subtreeIds) {
      deleteDocumentsByOwner(project.db, "chapter", id);
      deleteSnapshotsByOwner(project.db, "chapter", id);
      deleteAnnotationsByChapter(project.db, id);
    }
  }
  const purgedNodes = purgeOutlineNodes(project.root, topLevelIds);
  let purgedEntities = 0;
  for (const entity of listDeletedEntities(project.db)) {
    if (purgeEntity(project.db, entity.type, entity.id) === null) continue;
    purgedEntities += 1;
    if (entity.type === "reference") {
      deleteDocumentsByOwner(project.db, "reference", entity.id);
    }
  }
  return okParsed(c, trashClearResSchema, { purgedEntities, purgedNodes }, "clear trash");
});

function isSoftDeleted(tree: OutlineFileTree, nodeId: string): boolean {
  return !isVisibleNode(findOutlineNode(tree, nodeId));
}
