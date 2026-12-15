import { Hono } from "hono";
import {
  countDeltasForEntity,
  createEntity,
  createRelation,
  deleteRelation,
  eventOccursAt,
  getDocument,
  getEntity,
  listDocumentTexts,
  listEntities,
  listEntityDirectory,
  listEntityNames,
  listRelations,
  moveEvent,
  moveSetting,
  moveTimepoint,
  nowIso,
  readOutlineFile,
  RelationError,
  softDeleteEntity,
  updateEntity,
  upsertDocument,
  withTransaction,
  type Db,
} from "@whispering233/ai-editor-db";
import {
  blocksToPlainMd,
  DICTIONARY_ENTITY_TYPES,
  MENTION_SNIPPET_CONTEXT_CHARS,
  MENTION_SNIPPETS_PER_CHAPTER,
  numberVisibleOutline,
  type EntityType,
} from "@whispering233/ai-editor-shared";
import { characterMentionsQuerySchema, characterMentionsResSchema, entityCreateReqSchema, entityDirectoryResSchema, ENTITY_DATA_SCHEMAS, entityListQuerySchema, entityMoveReqSchema, entityTypeSchema, entityUpdateReqSchema, eventMoveToReqSchema, settingMoveReqSchema } from "@whispering233/ai-editor-shared/schemas";
import { entityCreateResSchema, entityDeleteResSchema, entityDetailResSchema, entityListResSchema, entityMoveResSchema, entityUpdateResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseBlockContent } from "../block-content.js";
import { parseJsonBody, parseQuery } from "../json-body.js";
import { okParsed, HttpError } from "../middleware/error.js";
import { collectCharacterMentions } from "../mentions.js";
import { requireCurrentProject } from "../project-context.js";
import { mapRelationError } from "./relation.js";

export const entityRoutes = new Hono();

export function parseTypeParam(type: string): EntityType {
  const parsed = entityTypeSchema.safeParse(type);
  if (!parsed.success) {
    throw new HttpError(400, "VALIDATION_ERROR", `非法实体类型: ${type}`);
  }
  return parsed.data;
}

function validateDataByType(type: EntityType, data: Record<string, unknown>): void {
  const check = ENTITY_DATA_SCHEMAS[type].safeParse(data);
  if (!check.success) {
    throw check.error;
  }
}

function splitReferenceContent(
  type: EntityType,
  data: Record<string, unknown> | undefined,
): { data: Record<string, unknown> | undefined; content: { raw: string; text: string } | null } {
  if (type !== "reference" || data === undefined || data.content === undefined) {
    return { data, content: null };
  }
  const raw = data.content;
  if (typeof raw !== "string") {
    throw new HttpError(400, "VALIDATION_ERROR", "content 必须是块数组 JSON 字符串");
  }
  const text = blocksToPlainMd(parseBlockContent(raw));
  const rest = { ...data };
  delete rest.content;
  return { data: rest, content: { raw, text } };
}

function stripLegacyReferenceContent(
  db: Db,
  type: EntityType,
  id: string,
  data: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (type !== "reference") return data;
  const existing = getEntity(db, id);
  if (existing === null || !("content" in existing.data)) return data;
  return { ...(data ?? {}), content: undefined };
}

function upsertReferenceContent(db: Db, ownerId: string, content: { raw: string; text: string }): void {
  upsertDocument(db, { ownerKind: "reference", ownerId, content: content.raw, contentText: content.text, now: nowIso() });
}

function moveEntity(db: Db, id: string, order: number, move: (db: Db, id: string, order: number, now: string) => unknown, notFoundMessage: string): void {
  if (move(db, id, order, nowIso()) === null) throw new HttpError(404, "ENTITY_NOT_FOUND", `${notFoundMessage}: ${id}`);
}

entityRoutes.get("/directory", (c) => {
  const project = requireCurrentProject();
  return okParsed(
    c,
    entityDirectoryResSchema,
    { items: listEntityDirectory(project.db, DICTIONARY_ENTITY_TYPES) },
    "entity directory",
  );
});

entityRoutes.get("/:type", (c) => {
  const project = requireCurrentProject();
  const type = parseTypeParam(c.req.param("type"));
  const data = parseQuery(c, entityListQuerySchema);
  const { q, offset, limit, sort, order, tag, parent_id, url } = data;
  const sourceUrl = type === "reference" && url !== "" ? url : undefined;
  const hasFilters = tag !== undefined || sourceUrl !== undefined;
  const result = listEntities(project.db, {
    type,
    q,
    offset,
    limit,
    sort,
    order,
    filters: hasFilters
      ? { ...(tag !== undefined ? { tags: [tag] } : {}), ...(sourceUrl !== undefined ? { url: sourceUrl } : {}) }
      : undefined,
    parentId: type === "setting" && parent_id !== "" ? parent_id : undefined,
  });
  if (type === "setting") {
    const { relations } = listRelations(
      project.db,
      { sourceType: "setting", targetType: "setting", relationType: "belongs_to" },
      1,
      project.root,
    );
    const parentByChild = new Map<string, { parentId: string; parentName?: string }>();
    for (const r of relations) {
      parentByChild.set(r.sourceId, {
        parentId: r.targetId,
        ...(r.targetName !== undefined ? { parentName: r.targetName } : {}),
      });
    }
    result.items = result.items.map((item) => {
      const parent = parentByChild.get(item.id);
      return parent !== undefined ? { ...item, ...parent } : item;
    });
  }
  return okParsed(c, entityListResSchema, {
      items: result.items,
      total: result.total,
      offset,
      limit,
    }, "entity list");
});

entityRoutes.get("/:type/:id", (c) => {
  const project = requireCurrentProject();
  parseTypeParam(c.req.param("type"));
  const id = c.req.param("id");
  const row = getEntity(project.db, id);
  if (row === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${id}`);
  }
  const doc = row.type === "reference" ? getDocument(project.db, "reference", id) : null;
  const deltaCount = countDeltasForEntity(project.db, id);
  const sourceRels = listRelations(project.db, { sourceId: row.id }, 1, project.root).relations;
  const targetRels = listRelations(project.db, { targetId: row.id }, 1, project.root).relations;
  const seenIds = new Set<string>();
  const relations = [...sourceRels, ...targetRels].filter((r) => {
    if (seenIds.has(r.id)) return false;
    seenIds.add(r.id);
    return true;
  });
  return okParsed(c, entityDetailResSchema, {
      id: row.id,
      type: row.type,
      name: row.name,
      data: doc === null ? row.data : { ...row.data, content: doc.content },
      relations,
      deltaCount,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }, "entity detail");
});

entityRoutes.get("/character/:id/mentions", (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  const row = getEntity(project.db, id);
  if (row === null || row.type !== "character") {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `人物不存在: ${id}`);
  }
  const query = parseQuery(c, characterMentionsQuerySchema);

  const textByChapter = new Map(
    listDocumentTexts(project.db, "chapter").map((item) => [item.ownerId, item.contentText]),
  );
  const chapters = numberVisibleOutline(readOutlineFile(project.root)).chapters.flatMap((chapter) => {
    const text = textByChapter.get(chapter.chapterId);
    if (text === undefined || text === "") return [];
    return [{ ...chapter, text }];
  });
  const entities = listEntityNames(project.db, ["character"]).map((entity) => ({
    name: entity.name,
    ...(entity.alias !== null ? { alias: entity.alias } : {}),
  }));
  const alias = typeof row.data.alias === "string" ? row.data.alias : null;
  const scan = collectCharacterMentions({
    target: { name: row.name, alias },
    entities,
    chapters,
    snippetsPerChapter: MENTION_SNIPPETS_PER_CHAPTER,
    snippetContextChars: MENTION_SNIPPET_CONTEXT_CHARS,
  });

  const items = scan.items.slice(query.offset, query.offset + query.limit);
  const firstChapter = scan.items[0];
  const first =
    firstChapter === undefined
      ? null
      : {
          chapterId: firstChapter.chapterId,
          chapterLabel: firstChapter.chapterLabel,
          chapterTitle: firstChapter.chapterTitle,
          chapterNumber: firstChapter.chapterNumber,
        };
  return okParsed(
    c,
    characterMentionsResSchema,
    {
      items,
      totalChapters: scan.totalChapters,
      totalMentions: scan.totalMentions,
      offset: query.offset,
      limit: query.limit,
      hasMore: query.offset + items.length < scan.items.length,
      first,
      indexable: scan.indexable,
    },
    "character mentions",
  );
});

entityRoutes.post("/:type", async (c) => {
  const project = requireCurrentProject();
  const type = parseTypeParam(c.req.param("type"));
  const body = await parseJsonBody(c, entityCreateReqSchema);
  if (body.data !== undefined) {
    validateDataByType(type, body.data);
  }
  const { data, content } = splitReferenceContent(type, body.data);
  const row = withTransaction(project.db, () => {
    const created = createEntity(project.db, { type, name: body.name, data: data ?? {} });
    if (content !== null) upsertReferenceContent(project.db, created.id, content);
    return created;
  });
  return okParsed(c, entityCreateResSchema, {
      id: row.id,
      type: row.type,
      name: row.name,
      data: content === null ? row.data : { ...row.data, content: content.raw },
      createdAt: row.created_at,
    }, "entity create", 201);
});

entityRoutes.put("/:type/:id", async (c) => {
  const project = requireCurrentProject();
  const type = parseTypeParam(c.req.param("type"));
  const id = c.req.param("id");
  const body = await parseJsonBody(c, entityUpdateReqSchema);
  if (body.data !== undefined) {
    validateDataByType(type, body.data);
  }
  const { data, content } = splitReferenceContent(type, body.data);
  const row = withTransaction(project.db, () => {
    const updated = updateEntity(project.db, id, {
      name: body.name,
      data: stripLegacyReferenceContent(project.db, type, id, data),
    });
    if (updated === null) {
      throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${id}`);
    }
    if (content !== null) upsertReferenceContent(project.db, id, content);
    return updated;
  });
  return okParsed(c, entityUpdateResSchema, { id: row.id, updated: true }, "entity update");
});

entityRoutes.put("/event/:id/move", async (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  const data = await parseJsonBody(c, entityMoveReqSchema);
  moveEntity(project.db, id, data.order, moveEvent, "事件不存在");
  return okParsed(c, entityMoveResSchema, { moved: true }, "event move");
});

entityRoutes.put("/timepoint/:id/move", async (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  const data = await parseJsonBody(c, entityMoveReqSchema);
  moveEntity(project.db, id, data.order, moveTimepoint, "时间点不存在");
  return okParsed(c, entityMoveResSchema, { moved: true }, "timepoint move");
});

class MoveToTargetNotFoundError extends Error {}

entityRoutes.put("/setting/:id/move", async (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  const data = await parseJsonBody(c, settingMoveReqSchema);
  try {
    const result = moveSetting(
      project.db,
      id,
      { parentId: data.parent_id, order: data.order },
      project.root,
    );
    if (result === null) {
      throw new HttpError(404, "ENTITY_NOT_FOUND", `设定不存在: ${id}`);
    }
    return okParsed(c, entityMoveResSchema, result, "setting move");
  } catch (err) {
    if (err instanceof RelationError) {
      if (err.code === "SETTING_CYCLE" || err.code === "ENDPOINT_NOT_FOUND") {
        throw new HttpError(400, "VALIDATION_ERROR", err.message);
      }
    }
    throw mapRelationError(err);
  }
});
entityRoutes.post("/event/:id/move_to", async (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  const data = await parseJsonBody(c, eventMoveToReqSchema);
  try {
    const result = withTransaction(project.db, () => {
      if (getEntity(project.db, id) === null) {
        throw new MoveToTargetNotFoundError();
      }
      const oldMount = eventOccursAt(project.db, id);
      const targetChanged = oldMount === null || oldMount.source_id !== data.timepoint_id;
      if (oldMount !== null && targetChanged) {
        deleteRelation(project.db, oldMount.id);
      }
      if (data.timepoint_id !== null && targetChanged) {
        createRelation(
          project.db,
          {
            sourceType: "timepoint",
            sourceId: data.timepoint_id,
            targetType: "event",
            targetId: id,
            relationType: "occurs_at",
          },
          project.root,
        );
      }
      const moved = moveEvent(project.db, id, data.order, nowIso());
      if (moved === null) {
        throw new MoveToTargetNotFoundError();
      }
      return moved;
    });
    return okParsed(c, entityMoveResSchema, result, "event move_to");
  } catch (err) {
    if (err instanceof MoveToTargetNotFoundError) {
      throw new HttpError(404, "ENTITY_NOT_FOUND", `事件不存在: ${id}`);
    }
    throw mapRelationError(err);
  }
});

entityRoutes.delete("/:type/:id", (c) => {
  const project = requireCurrentProject();
  parseTypeParam(c.req.param("type"));
  const id = c.req.param("id");
  const result = softDeleteEntity(project.db, id, nowIso());
  if (result === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${id}`);
  }
  return okParsed(c, entityDeleteResSchema, {
      deleted: true,
      cascaded: { relations: result.relations, deltas: result.deltas },
    }, "entity delete");
});
