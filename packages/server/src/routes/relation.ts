import { Hono } from "hono";
import {
  createRelation,
  deleteRelation,
  findOutlineNode,
  listRelations,
  nowIso,
  readOutlineFile,
  RelationError,
  updateRelationMetadata,
} from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import { HOOK_RELATION_TYPES, normalizeRelationMetadata } from "@whispering233/ai-editor-shared";
import {
  relationCreateReqSchema,
  relationQuerySchema,
  relationUpdateMetaReqSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { relationCreateResSchema, relationDeleteResSchema, relationQueryResSchema, relationUpdateResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody, parseQuery } from "../json-body.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

export const relationRoutes = new Hono();

function assertHookRelationSourceChapter(project: ProjectContext, sourceType: string, sourceId: string): void {
  if (sourceType !== "outline_node") {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `伏笔关系（plants/advances/resolves）的源端须为章大纲节点，当前为 ${sourceType}: ${sourceId}`,
    );
  }
  const node = findOutlineNode(readOutlineFile(project.root), sourceId);
  if (!isVisibleNode(node)) return;
  if (node.type !== "chapter") {
    throw new HttpError(400, "VALIDATION_ERROR", `伏笔锚点须为章（卷/场景不承载伏笔标记）: ${sourceId}`);
  }
}

relationRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const data = parseQuery(c, relationQuerySchema);
  const { depth, source_type, source_id, target_type, target_id, relation_type } = data;
  const result = listRelations(
    project.db,
    { sourceType: source_type, sourceId: source_id, targetType: target_type, targetId: target_id, relationType: relation_type },
    depth as 1 | 2 | 3,
    project.root,
  );
  return okParsed(c, relationQueryResSchema, result, "relations");
});

relationRoutes.post("/", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, relationCreateReqSchema);
  const { source_type, source_id, target_type, target_id, relation_type, metadata } = data;
  if ((HOOK_RELATION_TYPES as readonly string[]).includes(relation_type)) {
    assertHookRelationSourceChapter(project, source_type, source_id);
  }
  let row;
  try {
    row = createRelation(
      project.db,
      {
        sourceType: source_type,
        sourceId: source_id,
        targetType: target_type,
        targetId: target_id,
        relationType: relation_type,
        ...(metadata !== undefined ? { metadata: normalizeRelationMetadata(metadata) } : {}),
      },
      project.root,
    );
  } catch (err) {
    throw mapRelationError(err);
  }
  return okParsed(c, relationCreateResSchema, {
      id: row.id,
      relation: {
        sourceType: row.source_type,
        sourceId: row.source_id,
        targetType: row.target_type,
        targetId: row.target_id,
        relationType: row.relation_type,
      },
    }, "relation create", 201);
});

relationRoutes.delete("/:id", (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  const changes = deleteRelation(project.db, id);
  if (changes === 0) {
    throw new HttpError(404, "RELATION_NOT_FOUND", `关系不存在: ${id}`);
  }
  return okParsed(c, relationDeleteResSchema, { deleted: true as const }, "relation delete");
});

relationRoutes.put("/:id", async (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  const data = await parseJsonBody(c, relationUpdateMetaReqSchema);
  const metadata = normalizeRelationMetadata(data.metadata);
  const row = updateRelationMetadata(project.db, id, metadata, nowIso());
  if (row === null) {
    throw new HttpError(404, "RELATION_NOT_FOUND", `关系不存在: ${id}`);
  }
  return okParsed(c, relationUpdateResSchema, { updated: true as const }, "relation update");
});

export function mapRelationError(err: unknown): never {
  if (err instanceof RelationError) {
    switch (err.code) {
      case "RELATION_EXISTS":
        throw new HttpError(409, "RELATION_EXISTS", err.message);
      case "EVENT_ALREADY_MOUNTED":
        throw new HttpError(409, "EVENT_ALREADY_MOUNTED", err.message);
      case "ENDPOINT_NOT_FOUND":
      case "INVALID_RELATION_TYPE":
      case "SETTING_CYCLE":
        throw new HttpError(400, "VALIDATION_ERROR", err.message);
    }
  }
  throw err instanceof Error ? err : new HttpError(500, "INTERNAL_ERROR", "关系操作失败");
}
