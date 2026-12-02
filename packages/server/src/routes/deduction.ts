// 剧情推演路由（/api/v1/deduction/*，推演会话六个端点，2026-11）
//
// 契约：`docs/api/140-api-deduction.md`（六个端点的 Req/Res 字段与语义）、
// `docs/api/error-code.md`（四个推演错误码 + `OUTLINE_NODE_NOT_FOUND` / `VALIDATION_ERROR` / `KIND_MISMATCH`）；
// 设计与不变式见 `docs/design/70-deduction.md`、表结构见 `docs/db/30-db-deduction.md`「剧情推演三表」。
//
// 分工（**库读写唯一入口 = db 包 `queries/deduction.ts`，本层不碰表**）：
// - 请求 schema 单一来源 = shared `types/deduction.ts`；响应 schema 是类型契约，**响应一律过 `okParsed` 自检**
//   （`middleware/error.ts`：不符 → 500，不让「我们自己的 bug」被报成用户参数错）
// - 字段命名：**响应 camelCase**（`roundCount` / `parentCandidateId` / `selectedCandidateId` / `createdAt` /
//   `updatedAt`），`anchor` / `params` 是输入形状、原样回显（snake_case，见 shared `deduction.ts` 文件头）。
//   映射只在本文件的 `toSession` / `toRound` 两处，不散在 handler 里
// - `roundCount` 与「末轮」判定都在本层用既有查询组合（`listDeductionRounds`），不新增 db 计数函数
// - 推演只在小说工作区可用：整组中间件 `requireKind("novel")` 挂在 index.ts，handler 内
//   `assertWorkspaceKind` 是同口径兜底（与练习端点同款）
// - 推演**不进回收站**：删除 = 物理删（db 层同一事务删轮次），**不级联删副大纲**（draft 创建即脱钩）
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
import { HttpError, okParsed } from "../middleware/error.js";
import { assertWorkspaceKind } from "../middleware/kind.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

/** 推演路由（挂载于 /api/v1/deduction，index.ts） */
export const deductionRoutes = new Hono();

/** 推演不存在（详情 / 改名 / 删除 / 选中候选）→ 404 `DEDUCTION_SESSION_NOT_FOUND` */
function sessionNotFound(id: string): HttpError {
  return new HttpError(404, "DEDUCTION_SESSION_NOT_FOUND", `剧情推演不存在: ${id}`);
}

/** 副大纲不存在（作为边界起点时）→ 404 `DEDUCTION_DRAFT_NOT_FOUND` */
function draftNotFound(id: string): HttpError {
  return new HttpError(404, "DEDUCTION_DRAFT_NOT_FOUND", `副大纲不存在: ${id}`);
}

/**
 * JSON 列坏值（db 层把它降级成 null，见 `queries/deduction.ts` 的防御解析）→ 500。
 * `anchor` / `params` 在会话契约里都是**必选对象**：宁可显式报错，也不编一份假值让前端当真。
 * 坏行只可能来自外部改库（正常写入路径只序列化合法对象）。
 */
function requireJson<T>(value: T | null, label: string, id: string): T {
  if (value === null) {
    throw new HttpError(500, "INTERNAL_ERROR", `${label} 损坏（非 JSON 对象）: ${id}`);
  }
  return value;
}

/** 会话投影（列表 / 详情 / 新建 / 改名**共用一个形状**，`roundCount` 由调用点给） */
function toSession(row: DeductionSessionRow, roundCount: number): DeductionSession {
  return {
    id: row.id,
    name: row.name,
    anchor: requireJson(row.anchor, "边界起点", row.id),
    roundCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 轮次投影（`selectedCandidateId` 未选 = null，字段恒在） */
function toRound(row: DeductionRoundRow): DeductionRound {
  return {
    id: row.id,
    parentCandidateId: row.parent_candidate_id,
    params: requireJson(row.params, "轮次参数", row.id),
    selectedCandidateId: row.selected_candidate_id,
    createdAt: row.created_at,
    candidates: row.candidates,
  };
}

/** 轮次数（既有查询组合：一次推演几十轮，不新增 db 计数函数） */
function countRounds(project: ProjectContext, sessionId: string): number {
  return listDeductionRounds(project.db, sessionId).length;
}

/** 前置守卫（本组端点共用）：当前项目必须是小说的当前工作区（无项目 → 409 由 `requireCurrentProject` 给） */
function requireDeductionWorkspace(): ProjectContext {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "novel");
  return project;
}

/**
 * 起点校验（`POST /sessions` 的唯一入口；起点一旦创建不可改）。
 * - `kind="outline"`：起点必须是**未软删的章**，且祖先链无软删（可见性与 `GET /outline` 同宽）
 *   → 否则 400 `OUTLINE_NODE_NOT_FOUND`（140 文档把它写死为 400：这是参数语义错误，
 *   不是「取某个资源」的 404）
 * - `kind="draft"`：副大纲必须存在（404 `DEDUCTION_DRAFT_NOT_FOUND`），且 `chapter_id` 必须是它的生成章
 *   （400 `VALIDATION_ERROR`）
 * - `kind="volume"`：卷必须存在且未软删（400 `OUTLINE_NODE_NOT_FOUND`），`volume_id` 必须指向卷
 *   （400 `VALIDATION_ERROR`）；卷锚点没有「祖先链」校验——合法结构里卷直接挂 root。
 */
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
  // 祖先链：path[0] 是 root（恒不可删）、末位是节点自身，故取 slice(1, -1)（同 trash.ts restore 口径）
  for (const ancestorId of getOutlinePathIds(tree, anchor.chapter_id).slice(1, -1)) {
    if (findOutlineNode(tree, ancestorId)?.deleted === true) {
      throw new HttpError(400, "OUTLINE_NODE_NOT_FOUND", `边界起点的祖先已软删: ${ancestorId}`);
    }
  }
}

// GET /api/v1/deduction/sessions —— 全部推演（按 updatedAt 倒序；起点已失效的照常列出）
//
// 坏行（`anchor` 不是 JSON 对象）**跳过 + 记日志**，不让一行坏数据打挂整个列表
// （同 `consistency.ts` 对坏 outline.json 的处置）；详情端点仍显式 500 —— 直接要它就不能编假值。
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

// POST /api/v1/deduction/sessions —— 新建推演（起点创建后不可改；轮次为空）
deductionRoutes.post("/sessions", async (c) => {
  const project = requireDeductionWorkspace();
  const data = await parseJsonBody(c, deductionSessionCreateReqSchema);
  assertAnchorValid(project, data.anchor);
  const row = createDeductionSession(project.db, { name: data.name, anchor: data.anchor });
  return okParsed(c, deductionSessionCreateResSchema, { session: toSession(row, 0) }, "session");
});

// GET /api/v1/deduction/sessions/:id —— 详情：一次返回整棵树（轮次按 createdAt 升序，树由 parentCandidateId 重建）
deductionRoutes.get("/sessions/:id", (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  const row = getDeductionSession(project.db, id);
  if (row === null) throw sessionNotFound(id);
  const rounds = listDeductionRounds(project.db, id).map(toRound);
  return okParsed(c, deductionSessionDetailResSchema, { session: toSession(row, rounds.length), rounds }, "session");
});

// PATCH /api/v1/deduction/sessions/:id —— 改名（空对象 = 幂等：不写库、不推进 updatedAt）
deductionRoutes.patch("/sessions/:id", async (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  // 字段全可选 ⇒ 空 body 视为「不改」（否则空 body 会被当前端点的「空 body = 参数错」挡住）
  const data = await parseJsonBody(c, deductionSessionPatchReqSchema, { emptyAs: "object" });
  const existing = getDeductionSession(project.db, id);
  if (existing === null) throw sessionNotFound(id);
  const name = data.name;
  let row = existing;
  if (name !== undefined) {
    const stamped = renameDeductionSession(project.db, id, name);
    if (stamped === null) throw sessionNotFound(id); // 事务内复核存在性（上面读之后被删）
    row = { ...existing, name, updated_at: stamped.updatedAt };
  }
  return okParsed(c, deductionSessionPatchResSchema, { session: toSession(row, countRounds(project, id)) }, "session");
});

// DELETE /api/v1/deduction/sessions/:id —— 物理删（连同轮次；**不级联删副大纲**）
deductionRoutes.delete("/sessions/:id", (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  if (!deleteDeductionSession(project.db, id)) throw sessionNotFound(id);
  return okParsed(c, deductionSessionDeleteResSchema, { deleted: true }, "session delete");
});

// POST /api/v1/deduction/sessions/:id/select —— 记录「当前轮选中哪条」（同一轮的多次选中只留最后一次）
deductionRoutes.post("/sessions/:id/select", async (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  if (getDeductionSession(project.db, id) === null) throw sessionNotFound(id);
  const data = await parseJsonBody(c, deductionSelectReqSchema);
  const rounds = listDeductionRounds(project.db, id);
  const round = rounds.find((candidate) => candidate.id === data.round_id);
  // 轮次不属于本推演（含「轮次不存在」）→ **400**：推演本身存在，坏的是请求里的 round_id，
  // 属参数语义错误（借用 404 SESSION_NOT_FOUND 会让「推演不存在」与「轮次不存在」混成同一码）
  if (round === undefined) {
    throw new HttpError(400, "VALIDATION_ERROR", `推演轮次不属于该推演: ${data.round_id}`);
  }
  // 末轮判定（唯一判据）：**没有其它轮次的 parentCandidateId 指向本轮的候选** ⇒ 本轮无下游。
  // 改非末轮的选中会让已存在的下游轮次变成树上不可达的分支（面包屑只走选中路径）⇒ 400。
  const downstream = rounds.some(
    (other) =>
      other.id !== round.id &&
      other.parent_candidate_id !== null &&
      round.candidates.some((candidate) => candidate.id === other.parent_candidate_id),
  );
  if (downstream) {
    throw new HttpError(400, "VALIDATION_ERROR", `只能改末轮的选中（该轮已有下游轮次）: ${round.id}`);
  }
  // 候选必须属本轮：`selected_candidate_id` 无外键，写入侧守卫是唯一防线（落到树上就是坏引用）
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