import { Hono } from "hono";
import { addWritingChars, findOutlineNode, getDocument, getSnapshot, insertSnapshotIfDue, listSnapshots, readOutlineFile, trimSnapshots, upsertDocument } from "@whispering233/ai-editor-db";
import type { OutlineFileNode } from "@whispering233/ai-editor-shared";
import { isVisibleNode, blocksToPlainMd } from "@whispering233/ai-editor-shared";
import {
  manuscriptPutReqSchema,
  manuscriptRestoreReqSchema,
  manuscriptTextResSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { manuscriptGetResSchema, manuscriptPutResSchema, manuscriptSnapshotDetailResSchema, manuscriptSnapshotsResSchema } from "@whispering233/ai-editor-shared/schemas";
import { nowIso } from "@whispering233/ai-editor-db";
import { parseBlockContent } from "../block-content.js";
import { parseJsonBody } from "../json-body.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";
import { localDateKey } from "../local-date.js";

export const manuscriptRoutes = new Hono();

function requireChapterNode(project: ProjectContext, nodeId: string): OutlineFileNode {
  const node = findOutlineNode(readOutlineFile(project.root), nodeId);
  if (!isVisibleNode(node)) {
    throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  if (node.type !== "chapter") {
    throw new HttpError(400, "VALIDATION_ERROR", `正文只能挂在章节点上: ${nodeId}`);
  }
  return node;
}

interface SaveChapterInput {
  content: string;
  baseUpdatedAt?: string;
  forceSnapshot?: boolean;
}

function saveChapterContent(
  project: ProjectContext,
  nodeId: string,
  input: SaveChapterInput,
): { updatedAt: string; charCount: number } {
  const blocks = parseBlockContent(input.content);
  const existing = getDocument(project.db, "chapter", nodeId);
  const base = input.baseUpdatedAt;
  if (base !== undefined && (existing?.updated_at ?? null) !== base) {
    throw new HttpError(409, "DOCUMENT_STALE", "正文已被其他窗口修改");
  }
  const contentText = blocksToPlainMd(blocks);
  const savedAt = nowIso();
  const statsDelta = contentText.length - (existing?.content_text.length ?? 0);
  if (existing !== null && existing.content !== input.content) {
    try {
      const { inserted } = insertSnapshotIfDue(project.db, {
        ownerKind: "chapter",
        ownerId: nodeId,
        content: existing.content,
        charCount: existing.content_text.length,
        now: savedAt,
        force: input.forceSnapshot === true,
      });
      if (inserted) trimSnapshots(project.db, "chapter", nodeId, savedAt);
    } catch (err) {
      console.error("[snapshots] 历史快照写入失败（正文照常保存）:", err);
    }
  }
  const { updatedAt } = upsertDocument(project.db, {
    ownerKind: "chapter",
    ownerId: nodeId,
    content: input.content,
    contentText,
    now: savedAt,
  });
  if (statsDelta > 0) {
    try {
      addWritingChars(project.db, localDateKey(), statsDelta, updatedAt);
    } catch (err) {
      console.error("[stats] 码字统计写入失败（正文已保存）:", err);
    }
  }
  return { updatedAt, charCount: contentText.length };
}

manuscriptRoutes.get("/:chapterNodeId", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("chapterNodeId");
  requireChapterNode(project, nodeId);
  const row = getDocument(project.db, "chapter", nodeId);
  return okParsed(c, manuscriptGetResSchema, {
      chapterNodeId: nodeId,
      content: row?.content ?? "",
      updatedAt: row?.updated_at ?? null,
      charCount: row?.content_text.length ?? 0,
    }, "chapter content");
});

manuscriptRoutes.get("/:chapterNodeId/text", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("chapterNodeId");
  requireChapterNode(project, nodeId);
  const row = getDocument(project.db, "chapter", nodeId);
  const text = row?.content_text ?? "";
  return okParsed(c, manuscriptTextResSchema, { chapterNodeId: nodeId, text, charCount: text.length }, "GET /manuscript/:chapterNodeId/text");
});

manuscriptRoutes.get("/:chapterNodeId/snapshots", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("chapterNodeId");
  requireChapterNode(project, nodeId);
  return okParsed(c, manuscriptSnapshotsResSchema, { snapshots: listSnapshots(project.db, "chapter", nodeId) }, "chapter snapshots");
});

manuscriptRoutes.get("/:chapterNodeId/snapshots/:seq", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("chapterNodeId");
  requireChapterNode(project, nodeId);
  const seq = Number(c.req.param("seq"));
  if (!Number.isInteger(seq) || seq <= 0) {
    throw new HttpError(400, "VALIDATION_ERROR", `快照 seq 必须是正整数: ${c.req.param("seq")}`);
  }
  const row = getSnapshot(project.db, "chapter", nodeId, seq);
  if (row === null) {
    throw new HttpError(404, "SNAPSHOT_NOT_FOUND", `快照不存在: ${seq}`);
  }
  return okParsed(
    c,
    manuscriptSnapshotDetailResSchema,
    { seq: row.seq, createdAt: row.created_at, charCount: row.char_count, content: row.content },
    "chapter snapshot",
  );
});

manuscriptRoutes.put("/:chapterNodeId", async (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("chapterNodeId");
  requireChapterNode(project, nodeId);
  const data = await parseJsonBody(c, manuscriptPutReqSchema);
  const { updatedAt, charCount } = saveChapterContent(project, nodeId, {
    content: data.content,
    baseUpdatedAt: data.base_updated_at,
    forceSnapshot: data.force_snapshot,
  });
  return okParsed(c, manuscriptPutResSchema, { updated: true as const, updatedAt, charCount }, "save chapter");
});

manuscriptRoutes.post("/:chapterNodeId/restore", async (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("chapterNodeId");
  requireChapterNode(project, nodeId);
  const data = await parseJsonBody(c, manuscriptRestoreReqSchema);
  const target = getSnapshot(project.db, "chapter", nodeId, data.snapshot_id);
  if (target === null) {
    throw new HttpError(404, "SNAPSHOT_NOT_FOUND", `快照不存在: ${data.snapshot_id}`);
  }
  const current = getDocument(project.db, "chapter", nodeId);
  if (current !== null && current.content === target.content) {
    return okParsed(c, manuscriptPutResSchema, { updated: true as const, updatedAt: current.updated_at, charCount: current.content_text.length }, "restore snapshot");
  }
  const { updatedAt, charCount } = saveChapterContent(project, nodeId, {
    content: target.content,
    forceSnapshot: true,
  });
  return okParsed(c, manuscriptPutResSchema, { updated: true as const, updatedAt, charCount }, "restore snapshot");
});
