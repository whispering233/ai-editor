import { Hono } from "hono";
import {
  createPracticePiece,
  createPracticeSample,
  deletePracticePiece,
  deletePracticeSample,
  deleteStylePack,
  getPracticePiece,
  getPracticeSample,
  getStylePack,
  listPracticePieces,
  listPracticeSamples,
  updatePracticePieceDraft,
  updatePracticeSampleDraft,
  upsertStylePack,
  type PracticePieceRow,
  type PracticeSampleRow,
  type PracticeStylePackRow,
} from "@whispering233/ai-editor-db";
import type {
  PracticeFeedbackCard,
  PracticePieceDetail,
  PracticeSampleDetail,
  PracticeStylePack,
} from "@whispering233/ai-editor-shared";
import { resolveAuthor, resolveWork, type AuthorEntry } from "@whispering233/ai-editor-shared";
import {
  practiceDraftPutReqSchema,
  practicePieceCreateReqSchema,
  practiceSampleCreateReqSchema,
  practiceStylePackPutReqSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { practiceDeleteResSchema, practiceDraftPutResSchema, practicePieceDetailResSchema, practicePiecesResSchema, practiceSampleDetailResSchema, practiceSamplesResSchema, practiceStylePackResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody } from "../json-body.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { assertWorkspaceKind } from "../middleware/kind.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

export const practiceRoutes = new Hono();

function sampleNotFound(): HttpError {
  return new HttpError(404, "PRACTICE_NOT_FOUND", "练习样本不存在");
}

function pieceNotFound(): HttpError {
  return new HttpError(404, "PRACTICE_NOT_FOUND", "自由练习不存在");
}

function requirePracticeWorkspace(): { project: ProjectContext; author: AuthorEntry } {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "practice");
  const author = resolveAuthor(project.config.author_id);
  if (author === null) {
    throw new HttpError(400, "VALIDATION_ERROR", "练习工作区未关联预置作家");
  }
  return { project, author };
}

function toSampleDetail(row: PracticeSampleRow): PracticeSampleDetail {
  return {
    id: row.id,
    workId: row.work_id,
    excerptLabel: row.excerpt_label,
    text: row.text,
    draft: row.draft,
    feedback: row.feedback as PracticeFeedbackCard | null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPieceDetail(row: PracticePieceRow): PracticePieceDetail {
  return {
    id: row.id,
    topic: row.topic,
    brief: row.brief,
    topicSource: row.topic_source,
    draft: row.draft,
    feedback: row.feedback as PracticeFeedbackCard | null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

practiceRoutes.get("/samples", (c) => {
  const { project } = requirePracticeWorkspace();
  return okParsed(c, practiceSamplesResSchema, { samples: listPracticeSamples(project.db) }, "samples");
});

practiceRoutes.post("/samples", async (c) => {
  const { project, author } = requirePracticeWorkspace();
  const data = await parseJsonBody(c, practiceSampleCreateReqSchema);
  const workId = data.work_id ?? null;
  if (workId !== null && resolveWork(author.id, workId) === null) {
    throw new HttpError(400, "VALIDATION_ERROR", `未知的作品 id: ${workId}（须为预置作品清单内的 id）`);
  }
  const row = createPracticeSample(project.db, {
    workId,
    excerptLabel: data.excerpt_label,
    text: data.text,
  });
  return okParsed(c, practiceSampleDetailResSchema, toSampleDetail(row), "sample create");
});

practiceRoutes.get("/samples/:id", (c) => {
  const { project } = requirePracticeWorkspace();
  const row = getPracticeSample(project.db, c.req.param("id"));
  if (row === null) throw sampleNotFound();
  return okParsed(c, practiceSampleDetailResSchema, toSampleDetail(row), "sample detail");
});

practiceRoutes.put("/samples/:id", async (c) => {
  const { project } = requirePracticeWorkspace();
  const data = await parseJsonBody(c, practiceDraftPutReqSchema);
  const result = updatePracticeSampleDraft(project.db, c.req.param("id"), data.draft);
  if (result === null) throw sampleNotFound();
  return okParsed(c, practiceDraftPutResSchema, result, "sample draft");
});

practiceRoutes.delete("/samples/:id", (c) => {
  const { project } = requirePracticeWorkspace();
  if (!deletePracticeSample(project.db, c.req.param("id"))) throw sampleNotFound();
  return okParsed(c, practiceDeleteResSchema, { deleted: true as const }, "sample delete");
});

function toStylePack(author: AuthorEntry, override: PracticeStylePackRow | null): PracticeStylePack {
  return {
    authorId: author.id,
    content: override?.content ?? author.styleNotes,
    customized: override !== null,
    updatedAt: override?.updated_at ?? null,
  };
}

practiceRoutes.get("/style-pack", (c) => {
  const { project, author } = requirePracticeWorkspace();
  return okParsed(c, practiceStylePackResSchema, toStylePack(author, getStylePack(project.db, author.id)), "style pack");
});

practiceRoutes.put("/style-pack", async (c) => {
  const { project, author } = requirePracticeWorkspace();
  const data = await parseJsonBody(c, practiceStylePackPutReqSchema);
  return okParsed(c, practiceStylePackResSchema, toStylePack(author, upsertStylePack(project.db, author.id, data.content)), "style pack");
});

practiceRoutes.delete("/style-pack", (c) => {
  const { project, author } = requirePracticeWorkspace();
  deleteStylePack(project.db, author.id);
  return okParsed(c, practiceStylePackResSchema, toStylePack(author, null), "style pack");
});

practiceRoutes.get("/free", (c) => {
  const { project } = requirePracticeWorkspace();
  return okParsed(c, practicePiecesResSchema, { pieces: listPracticePieces(project.db) }, "pieces");
});

practiceRoutes.post("/free", async (c) => {
  const { project } = requirePracticeWorkspace();
  const data = await parseJsonBody(c, practicePieceCreateReqSchema);
  const row = createPracticePiece(project.db, {
    topicSource: data.topic_source,
    topic: data.topic,
    brief: data.brief,
  });
  return okParsed(c, practicePieceDetailResSchema, toPieceDetail(row), "piece create");
});

practiceRoutes.get("/free/:id", (c) => {
  const { project } = requirePracticeWorkspace();
  const row = getPracticePiece(project.db, c.req.param("id"));
  if (row === null) throw pieceNotFound();
  return okParsed(c, practicePieceDetailResSchema, toPieceDetail(row), "piece detail");
});

practiceRoutes.put("/free/:id", async (c) => {
  const { project } = requirePracticeWorkspace();
  const data = await parseJsonBody(c, practiceDraftPutReqSchema);
  const result = updatePracticePieceDraft(project.db, c.req.param("id"), data.draft);
  if (result === null) throw pieceNotFound();
  return okParsed(c, practiceDraftPutResSchema, result, "piece draft");
});

practiceRoutes.delete("/free/:id", (c) => {
  const { project } = requirePracticeWorkspace();
  if (!deletePracticePiece(project.db, c.req.param("id"))) throw pieceNotFound();
  return okParsed(c, practiceDeleteResSchema, { deleted: true as const }, "piece delete");
});