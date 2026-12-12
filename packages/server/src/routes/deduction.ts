import { Hono } from "hono";
import {
  createDeductionSession,
  deleteDeductionSession,
  findOutlineNode,
  getDeductionDraft,
  getDeductionSession,
  getOutlinePathIds,
  listDeductionRounds,
  listDeductionSessions,
  readOutlineFile,
  renameDeductionSession,
  setSelectedCandidate,
  type DeductionRoundRow,
  type DeductionSessionRow,
} from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import type { DeductionAnchor, DeductionRound, DeductionSession } from "@whispering233/ai-editor-shared";
import {
  deductionSelectReqSchema,
  deductionSelectResSchema,
  deductionSessionCreateReqSchema,
  deductionSessionCreateResSchema,
  deductionSessionDeleteResSchema,
  deductionSessionDetailResSchema,
  deductionSessionPatchReqSchema,
  deductionSessionPatchResSchema,
  deductionSessionsResSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody } from "../json-body.js";
import { requireJsonColumn } from "../json-column.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { assertWorkspaceKind } from "../middleware/kind.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

export const deductionRoutes = new Hono();

function sessionNotFound(id: string): HttpError {
  return new HttpError(404, "DEDUCTION_SESSION_NOT_FOUND", `剧情推演不存在: ${id}`);
}

function draftNotFound(id: string): HttpError {
  return new HttpError(404, "DEDUCTION_DRAFT_NOT_FOUND", `副大纲不存在: ${id}`);
}

function toSession(row: DeductionSessionRow, roundCount: number): DeductionSession {
  return {
    id: row.id,
    name: row.name,
    anchor: requireJsonColumn(row.anchor, "边界起点", row.id),
    roundCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRound(row: DeductionRoundRow): DeductionRound {
  return {
    id: row.id,
    parentCandidateId: row.parent_candidate_id,
    params: requireJsonColumn(row.params, "轮次参数", row.id),
    selectedCandidateId: row.selected_candidate_id,
    createdAt: row.created_at,
    candidates: row.candidates,
  };
}

function countRounds(project: ProjectContext, sessionId: string): number {
  return listDeductionRounds(project.db, sessionId).length;
}

function requireDeductionWorkspace(): ProjectContext {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "novel");
  return project;
}

function assertAnchorValid(project: ProjectContext, anchor: DeductionAnchor): void {
  if (anchor.kind === "draft") {
    const draft = getDeductionDraft(project.db, anchor.draft_id);
    if (draft === null) throw draftNotFound(anchor.draft_id);
    if (!draft.chapters.some((chapter) => chapter.id === anchor.chapter_id)) {
      throw new HttpError(400, "VALIDATION_ERROR", `章不属于该副大纲: ${anchor.chapter_id}`);
    }
    return;
  }
  const tree = readOutlineFile(project.root);
  if (anchor.kind === "volume") {
    const volume = findOutlineNode(tree, anchor.volume_id);
    if (!isVisibleNode(volume)) {
      throw new HttpError(400, "OUTLINE_NODE_NOT_FOUND", `边界起点卷不存在或已软删: ${anchor.volume_id}`);
    }
    if (volume.type !== "volume") {
      throw new HttpError(400, "VALIDATION_ERROR", `边界起点不是卷: ${anchor.volume_id}`);
    }
    return;
  }
  const node = findOutlineNode(tree, anchor.chapter_id);
  if (node === undefined || node.deleted === true || node.type !== "chapter") {
    throw new HttpError(400, "OUTLINE_NODE_NOT_FOUND", `边界起点不存在或不是可见章: ${anchor.chapter_id}`);
  }
  for (const ancestorId of getOutlinePathIds(tree, anchor.chapter_id).slice(1, -1)) {
    if (findOutlineNode(tree, ancestorId)?.deleted === true) {
      throw new HttpError(400, "OUTLINE_NODE_NOT_FOUND", `边界起点的祖先已软删: ${ancestorId}`);
    }
  }
}

deductionRoutes.get("/sessions", (c) => {
  const project = requireDeductionWorkspace();
  const sessions = listDeductionSessions(project.db).flatMap((row) => {
    try {
      return [toSession(row, countRounds(project, row.id))];
    } catch (err) {
      console.error("[deduction] 推演行损坏，已从列表跳过:", row.id, err);
      return [];
    }
  });
  return okParsed(c, deductionSessionsResSchema, { sessions }, "sessions");
});

deductionRoutes.post("/sessions", async (c) => {
  const project = requireDeductionWorkspace();
  const data = await parseJsonBody(c, deductionSessionCreateReqSchema);
  assertAnchorValid(project, data.anchor);
  const row = createDeductionSession(project.db, { name: data.name, anchor: data.anchor });
  return okParsed(c, deductionSessionCreateResSchema, { session: toSession(row, 0) }, "session");
});

deductionRoutes.get("/sessions/:id", (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  const row = getDeductionSession(project.db, id);
  if (row === null) throw sessionNotFound(id);
  const rounds = listDeductionRounds(project.db, id).map(toRound);
  return okParsed(c, deductionSessionDetailResSchema, { session: toSession(row, rounds.length), rounds }, "session");
});

deductionRoutes.patch("/sessions/:id", async (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  const data = await parseJsonBody(c, deductionSessionPatchReqSchema, { emptyAs: "object" });
  const existing = getDeductionSession(project.db, id);
  if (existing === null) throw sessionNotFound(id);
  const name = data.name;
  let row = existing;
  if (name !== undefined) {
    const stamped = renameDeductionSession(project.db, id, name);
    if (stamped === null) throw sessionNotFound(id);
    row = { ...existing, name, updated_at: stamped.updatedAt };
  }
  return okParsed(c, deductionSessionPatchResSchema, { session: toSession(row, countRounds(project, id)) }, "session");
});

deductionRoutes.delete("/sessions/:id", (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  if (!deleteDeductionSession(project.db, id)) throw sessionNotFound(id);
  return okParsed(c, deductionSessionDeleteResSchema, { deleted: true }, "session delete");
});

deductionRoutes.post("/sessions/:id/select", async (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  if (getDeductionSession(project.db, id) === null) throw sessionNotFound(id);
  const data = await parseJsonBody(c, deductionSelectReqSchema);
  const rounds = listDeductionRounds(project.db, id);
  const round = rounds.find((candidate) => candidate.id === data.round_id);
  if (round === undefined) {
    throw new HttpError(400, "VALIDATION_ERROR", `推演轮次不属于该推演: ${data.round_id}`);
  }
  const downstream = rounds.some(
    (other) =>
      other.id !== round.id &&
      other.parent_candidate_id !== null &&
      round.candidates.some((candidate) => candidate.id === other.parent_candidate_id),
  );
  if (downstream) {
    throw new HttpError(400, "VALIDATION_ERROR", `只能改末轮的选中（该轮已有下游轮次）: ${round.id}`);
  }
  if (!round.candidates.some((candidate) => candidate.id === data.candidate_id)) {
    throw new HttpError(400, "VALIDATION_ERROR", `候选不属于该轮: ${data.candidate_id}`);
  }
  setSelectedCandidate(project.db, round.id, data.candidate_id);
  return okParsed(
    c,
    deductionSelectResSchema,
    { round: { id: round.id, selectedCandidateId: data.candidate_id } },
    "select",
  );
});