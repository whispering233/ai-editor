// 段落批注路由（2026-12）：GET/PATCH/DELETE /api/v1/annotation
//
// 契约单一来源：`docs/api/190-api-annotations.md`；设计见 `docs/design/95-annotations.md`；
// 表结构见 `docs/db/10-db-novel.md`「annotation_records」。
//
// 口径：
// - **没有 POST**：批注只能由 AI 经 `submit_annotations` 工具写入（作者写批注未排期）
// - GET 必须带 `chapter_id`（全库批次会把「跨章收件箱」提前拖进来）；**不分页**（单章量级 =
//   每轮上限 × 重审次数）
// - 可见性：章不存在 / 不是 chapter → 404 / 400；**章软删 ⇒ GET 空列表**（写作页可能持有过期
//   id，空列表比报错更好降级），而 PATCH / DELETE 一律 404 `ANNOTATION_NOT_FOUND`
//   （不可见对象按不存在处理，与 GET 的「整批不可见」同一口径）
// - 工作区守卫由 mounts.ts 挂 `requireKind("novel")`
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

/** 段落批注路由（挂载于 /api/v1/annotation） */
export const annotationRoutes = new Hono();

/** 在大纲树里按 id 找节点（不判可见性——调用方各自决定怎么用） */
function findNode(nodes: OutlineFileNode[], id: string): OutlineFileNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const hit = findNode((node as { children?: OutlineFileNode[] }).children ?? [], id);
    if (hit !== null) return hit;
  }
  return null;
}

/** 响应形态（行 → API）：列名 snake_case → 契约 camelCase */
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

/** 状态计数（客户端徽标直接消费，不再自算） */
function countByStatus(rows: AnnotationRow[]) {
  return {
    open: rows.filter((r) => r.status === "open").length,
    resolved: rows.filter((r) => r.status === "resolved").length,
    dismissed: rows.filter((r) => r.status === "dismissed").length,
  };
}

// GET /api/v1/annotation?chapter_id=ch-* —— 按章列出（含状态计数）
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
  // 章软删 ⇒ 整批不可见：空列表，不报错（`isVisibleNode` 只判自身；卷软删会级联标记子树，
  // 正常写入路径下已覆盖，手改 outline.json 的畸形树不在此兜底）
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

// PATCH /api/v1/annotation/:id —— 三态互相切换（写同值也推进 updated_at）
annotationRoutes.patch("/:id", async (c) => {
  const project = requireCurrentProject();
  const body = await parseJsonBody(c, annotationPatchReqSchema, { emptyAs: "object" });
  const id = c.req.param("id");

  // **先查后写**：可见性判定必须在写库之前——否则软删章上会先落状态、再回 404，
  // 章还原后批注被静默改掉（「不可见对象按不存在处理」就不成立了）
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

// DELETE /api/v1/annotation/:id —— 物理删（不进回收站）
annotationRoutes.delete("/:id", (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");

  const existing = findAnnotationById(project.db, id);
  if (existing === null) {
    throw new HttpError(404, "ANNOTATION_NOT_FOUND", `批注不存在: ${id}`);
  }
  // 章已不可见（软删 / 已被删）⇒ 与不存在同码（不可见对象一律按不存在处理）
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
