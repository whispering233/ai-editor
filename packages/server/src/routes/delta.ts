import { Hono } from "hono";
import { computeState, findOutlineNode, getEntity, insertDelta, listDeltasByNode, readOutlineFile } from "@whispering233/ai-editor-db";
import type { DeltaChange, OutlineFileNode } from "@whispering233/ai-editor-shared";
import { isVisibleNode, ENTITY_TYPES, mapRowToDelta } from "@whispering233/ai-editor-shared";
import { deltaComputeReqSchema, deltaCreateReqSchema } from "@whispering233/ai-editor-shared/schemas";
import { deltaByNodeResSchema, deltaComputeResSchema, deltaCreateResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody } from "../json-body.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

export const deltaRoutes = new Hono();

function assertOutlineNode(project: ProjectContext, nodeId: string): OutlineFileNode {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, nodeId);
  if (!isVisibleNode(node)) {
    throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  return node;
}

function assertDeltaAnchorChapter(node: OutlineFileNode, nodeId: string): void {
  if (node.type !== "chapter") {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `变更记录的触发节点须为章（卷/场景不承载变更记录）: ${nodeId}`,
    );
  }
}

function validateChangesByOp(changes: DeltaChange[]): void {
  for (let i = 0; i < changes.length; i++) {
    const { op, from, to, value } = changes[i];
    const missing: string[] = [];
    switch (op) {
      case "set":
        if (to === undefined) missing.push("to");
        break;
      case "update":
        if (from === undefined) missing.push("from");
        if (to === undefined) missing.push("to");
        break;
      case "add":
        if (value === undefined) missing.push("value");
        break;
      case "remove":
        if (value === undefined) missing.push("value");
        break;
    }
    if (missing.length > 0) {
      throw new HttpError(400, "VALIDATION_ERROR", `changes[${i}] op=${op} 缺少必填字段: ${missing.join("/")}`);
    }
  }
}

function assertDeltaTargetType(targetType: string): void {
  const allowed = ENTITY_TYPES.filter((t) => t !== "event");
  if (!(allowed as readonly string[]).includes(targetType)) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `非法变更目标类型: ${targetType}（变更目标仅限实体类型: ${allowed.join("/")}；event 不产生 Delta）`,
    );
  }
}

deltaRoutes.post("/", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, deltaCreateReqSchema);
  const { node_id, target_type, target_id, changes, description } = data;
  assertDeltaTargetType(target_type);
  const node = assertOutlineNode(project, node_id);
  assertDeltaAnchorChapter(node, node_id);
  validateChangesByOp(changes);
  const row = insertDelta(project.db, {
    nodeId: node_id,
    targetType: target_type,
    targetId: target_id,
    changes,
    description,
  });
  return okParsed(c, deltaCreateResSchema, { id: row.id, applied: mapRowToDelta(row) }, "delta create", 201);
});

deltaRoutes.get("/node/:nodeId", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("nodeId");
  const deltas = listDeltasByNode(project.db, nodeId, project.root);
  return okParsed(c, deltaByNodeResSchema, { nodeId, deltas }, "deltas by node");
});

deltaRoutes.post("/compute", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, deltaComputeReqSchema);
  const { target_type, target_id, at_node_id } = data;
  assertOutlineNode(project, at_node_id);
  if (getEntity(project.db, target_id) === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${target_id}`);
  }
  const result = computeState(project.db, project.root, {
    targetType: target_type,
    targetId: target_id,
    atNodeId: at_node_id,
  });
  if (result === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${target_id}`);
  }
  return okParsed(c, deltaComputeResSchema, result, "delta compute");
});
