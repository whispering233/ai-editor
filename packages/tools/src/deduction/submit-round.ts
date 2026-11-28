// 提交工具：submit_deduction_round（剧情推演，2026-11）
//
// 语义（docs/design/70-deduction.md §4 / §4.1、docs/api/140-api-deduction.md「提交工具」）：
// 推演**不是提案**——候选是 AI 自己的产出（同练习提交工具族：直接写库、`details` 随帧下发），
// 不改任何创作数据。工具面**只写轮次**，不写会话行（`session.updated_at` 只随改名推进）。
//
// 三条不变量：
// - **候选数恰好 N 条、每候选章数 ≤ 本轮 `params.chapter_count`**：三条必须同刻同构才能对照，
//   校验失败即工具失败（结构化错误喂回模型自纠），不写库
// - **模型不提供 `id` / `ord`**：候选 id 由 db 层生成、`ord` 按数组序归一（TypeBox schema 已挡）
// - **重跑 = 替换当前轮**：`replaceRoundId` 必须是同一推演的**叶子轮**（无下游轮次挂在它的候选上），
//   删旧 + 写新在**同一个事务**里（失败不产生半截状态）
//
// 返回值：`ToolAckResult` 信封——`ack` 是一句话，`details` 是落库后的轮次行（含服务端生成的
// 候选 id / `ord`）。信封的拆分在 agent 适配层（见 `registry.ts` 的 `ToolAckResult` 注释）。

import {
  deleteDeductionRound,
  getDeductionSession,
  insertDeductionRound,
  listDeductionRounds,
  withTransaction,
  type DeductionCandidateInput,
  type DeductionRoundRow,
} from "@whispering233/ai-editor-db";
// 运行时 zod schema 从 shared 的 /schemas 子路径取（主出口是类型-only barrel，禁把 zod 拉进 barrel）
import { nodeTagsSchema } from "@whispering233/ai-editor-shared/schemas";
import type { DeductionToolContext, ToolContext } from "../context.js";
import type { ToolAckResult } from "../registry.js";
import type { SubmitDeductionRoundArgs } from "../schemas/index.js";

/** 单条候选入参（= schema 推断出的单条形状；`SubmitDeductionRoundArgs["candidates"][number]`） */
type CandidateArgs = SubmitDeductionRoundArgs["candidates"][number];

/** 提交结果：`ack` 一句话，`details` = 落库的轮次行 */
export type SubmitDeductionRoundResult = ToolAckResult<DeductionRoundRow>;

/**
 * 提交本轮三条候选（`deduction_rounds` 的唯一写入点）。
 * @throws Error `ToolContext.deduction` 缺失（装配错误）；推演不存在；候选形状非法；
 *   `replaceRoundId` 不属本推演或不是叶子轮
 */
export function runSubmitDeductionRound(ctx: ToolContext, args: SubmitDeductionRoundArgs): SubmitDeductionRoundResult {
  const deduction = requireDeductionContext(ctx);
  validateCandidates(args.candidates, deduction.params.chapter_count);
  if (getDeductionSession(ctx.db, deduction.sessionId) === null) {
    throw new Error(`推演不存在（session_id=${deduction.sessionId}）——提交工具只写已存在的推演`);
  }

  return withTransaction(ctx.db, () => {
    // 存在性与叶子轮判定必须在事务内：判定与删除之间不得插入别的写入（同 practice 写入侧口径）
    const existing = listDeductionRounds(ctx.db, deduction.sessionId);
    if (deduction.replaceRoundId !== undefined) {
      assertReplaceableRound(existing, deduction.replaceRoundId);
    }
    // 轮次序号（1 起）：被替换的旧轮让出它的位置，其余轮次不受影响
    const roundOrdinal = existing.filter((round) => round.id !== deduction.replaceRoundId).length + 1;
    if (deduction.replaceRoundId !== undefined) {
      deleteDeductionRound(ctx.db, deduction.replaceRoundId);
    }
    const row = insertDeductionRound(ctx.db, {
      sessionId: deduction.sessionId,
      parentCandidateId: deduction.parentCandidateId ?? null,
      params: deduction.params,
      candidates: args.candidates.map(toCandidateInput),
    });
    return { ack: ackText(row, roundOrdinal), details: row };
  });
}

/**
 * 推演上下文必须存在：该工具只在推演会话里注册，缺失即装配错误
 *（不是模型能自纠的问题，故消息里直说装配）。
 */
function requireDeductionContext(ctx: ToolContext): DeductionToolContext {
  const deduction = ctx.deduction;
  if (deduction === undefined) {
    throw new Error(
      "submit_deduction_round 只应在推演会话里调用：ToolContext.deduction 缺失（装配错误——服务端应在推演请求的 ToolContext 上注入 sessionId / params）",
    );
  }
  return deduction;
}

/**
 * 候选的业务校验（schema 表达不了的部分）：label `trim` 后非空、章数不超本轮上界、
 * `tags` 走 shared `nodeTagsSchema`（条数与单字长度上限的唯一来源，不在 schema 里复述数字）。
 * @throws Error 第一条不合规的候选 / 章的位置与原因
 */
function validateCandidates(candidates: readonly CandidateArgs[], chapterCount: number): void {
  candidates.forEach((candidate, candidateIndex) => {
    const at = `第 ${candidateIndex + 1} 条候选`;
    if (candidate.label.trim() === "") {
      throw new Error(`${at}的 label 为空（trim 后必须非空）——走向标签是三条对照的判据，不能留空`);
    }
    if (candidate.chapters.length > chapterCount) {
      throw new Error(
        `${at}有 ${candidate.chapters.length} 章，超出本轮 chapter_count=${chapterCount}——三条都用本轮章数；要更长请由作者改参数后重跑整轮`,
      );
    }
    candidate.chapters.forEach((chapter, chapterIndex) => {
      if (chapter.tags === undefined) return;
      const parsed = nodeTagsSchema.safeParse(chapter.tags);
      if (!parsed.success) {
        throw new Error(
          `${at}第 ${chapterIndex + 1} 章的 tags 非法（与大纲节点的剧情线标签同一份校验：条数上限与单字长度见 nodeTagsSchema）`,
        );
      }
    });
  });
}

/**
 * 旧轮必须可替换：属本推演 + 叶子轮。
 * 叶子轮判据 = 没有其它轮次的 `parent_candidate_id` 指向它的任一候选（下游轮次依赖它，
 * 删掉会让下游变成树上不可达的分支）。
 * @throws Error 轮次不在本推演（含不存在）/ 已有下游轮次
 */
function assertReplaceableRound(rounds: readonly DeductionRoundRow[], roundId: string): void {
  const target = rounds.find((round) => round.id === roundId);
  if (target === undefined) {
    throw new Error(`replace_round_id=${roundId} 不属于本推演（或不存在）——只能重跑当前推演的轮次`);
  }
  const candidateIds = new Set(target.candidates.map((candidate) => candidate.id));
  const downstream = rounds.find(
    (round) => round.parent_candidate_id !== null && candidateIds.has(round.parent_candidate_id),
  );
  if (downstream !== undefined) {
    throw new Error(
      `replace_round_id=${roundId} 不是叶子轮（下游轮次 ${downstream.id} 挂在它的候选上）——重跑只发生在路径末端，不支持丢弃下游`,
    );
  }
}

/**
 * 参数 → db 入参：`label` 去首尾空白（`label` 是三条对照的判据，带空白会让标签看起来一样却不等），
 * 章序与候选 id 都由 db 层按数组序生成（本层不传）。
 */
function toCandidateInput(candidate: CandidateArgs): DeductionCandidateInput {
  return {
    label: candidate.label.trim(),
    chapters: candidate.chapters.map((chapter) => ({
      title: chapter.title,
      summary: chapter.summary,
      ...(chapter.function === undefined ? {} : { function: chapter.function }),
      ...(chapter.tension === undefined ? {} : { tension: chapter.tension }),
      ...(chapter.tags === undefined ? {} : { tags: chapter.tags }),
    })),
  };
}

/** 回填模型的一句话：候选正文只在 `details` 里，不在这里复述（避免三条候选回灌上下文） */
function ackText(row: DeductionRoundRow, roundOrdinal: number): string {
  return (
    `已提交 ${row.candidates.length} 条候选（第 ${roundOrdinal} 轮，round_id=${row.id}）。` +
    "候选正文已随工具结果下发给界面，本条结果不再复述：不要重发候选、也不要假设作者已选中任何一条。"
  );
}