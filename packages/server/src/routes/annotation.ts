import { Hono } from "hono";
import {
  annotationDeleteResSchema,
  annotationListQuerySchema,
  annotationListResSchema,
  annotationPatchReqSchema,
  annotationPatchResSchema,
} from "@whispering233/ai-editor-shared/schemas";
import {
  deleteAnnotationById,
  findAnnotationById,
  listAnnotationsByChapter,
  nowIso,
  readOutlineFile,
  updateAnnotationStatus,
  type AnnotationRow,
} from "@whispering233/ai-editor-db";
import { isVisibleNode, type OutlineFileNode } from "@whispering233/ai-editor-shared";
import { HttpError, okParsed } from "../middleware/error.js";
import { parseJsonBody, parseQuery } from "../json-body.js";
import { requireCurrentProject } from "../project-context.js";

export const annotationRoutes = new Hono();

function findNode(nodes: OutlineFileNode[], id: string): OutlineFileNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const hit = findNode((node as { children?: OutlineFileNode[] }).children ?? [], id);
    if (hit !== null) return hit;
  }
  return null;
}

function toItem(row: AnnotationRow) {
  return {
    id: row.id,
    chapterId: row.chapter_id,
    quote: row.quote,
    body: row.body,
    author: "ai" as const,
    status: row.status,
    kind: row.kind,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function countByStatus(rows: AnnotationRow[]) {
  return {
    open: rows.filter((r) => r.status === "open").length,
    resolved: rows.filter((r) => r.status === "resolved").length,
    dismissed: rows.filter((r) => r.status === "dismissed").length,
  };
}

annotationRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const query = parseQuery(c, annotationListQuerySchema);

  const outline = readOutlineFile(project.root);
  const node = outline === null ? null : findNode(outline.children, query.chapter_id);
  if (node === null) {
    throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `章不存在: ${query.chapter_id}`);
  }
  if (node.type !== "chapter") {
    throw new HttpError(400, "VALIDATION_ERROR", "批注只能挂在章上（卷 / 场不支持）");
  }
  if (!isVisibleNode(node)) {
    return okParsed(
      c,
      annotationListResSchema,
      { items: [], counts: { open: 0, resolved: 0, dismissed: 0 } },
      "annotation list",
    );
  }

  const rows = listAnnotationsByChapter(project.db, query.chapter_id);
  return okParsed(
    c,
    annotationListResSchema,
    { items: rows.map(toItem), counts: countByStatus(rows) },
    "annotation list",
  );
});

annotationRoutes.patch("/:id", async (c) => {
  const project = requireCurrentProject();
  const body = await parseJsonBody(c, annotationPatchReqSchema, { emptyAs: "object" });
  const id = c.req.param("id");

  const existing = findAnnotationById(project.db, id);
  if (existing === null) {
    throw new HttpError(404, "ANNOTATION_NOT_FOUND", `批注不存在: ${id}`);
  }
  const outline = readOutlineFile(project.root);
  const node = outline === null ? null : findNode(outline.children, existing.chapter_id);
  if (node === null || !isVisibleNode(node)) {
    throw new HttpError(404, "ANNOTATION_NOT_FOUND", `批注不存在: ${id}`);
  }

  const updated = updateAnnotationStatus(project.db, id, body.status, nowIso());
  if (updated === null) {
    throw new HttpError(404, "ANNOTATION_NOT_FOUND", `批注不存在: ${id}`);
  }

  return okParsed(
    c,
    annotationPatchResSchema,
    { id: updated.id, status: updated.status, updatedAt: updated.updated_at },
    "annotation patch",
  );
});

annotationRoutes.delete("/:id", (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");

  const existing = findAnnotationById(project.db, id);
  if (existing === null) {
    throw new HttpError(404, "ANNOTATION_NOT_FOUND", `批注不存在: ${id}`);
  }
  const outline = readOutlineFile(project.root);
  const node = outline === null ? null : findNode(outline.children, existing.chapter_id);
  if (node === null || !isVisibleNode(node)) {
    throw new HttpError(404, "ANNOTATION_NOT_FOUND", `批注不存在: ${id}`);
  }
  if (!deleteAnnotationById(project.db, id)) {
    throw new HttpError(404, "ANNOTATION_NOT_FOUND", `批注不存在: ${id}`);
  }
  return okParsed(c, annotationDeleteResSchema, { deleted: true as const }, "annotation delete");
});
