import {
  deleteDeductionRound,
  getDeductionSession,
  insertDeductionRound,
  listDeductionRounds,
  withTransaction,
  type DeductionCandidateInput,
  type DeductionRoundRow,
} from "@whispering233/ai-editor-db";
import { nodeTagsSchema } from "@whispering233/ai-editor-shared/schemas";
import type { DeductionToolContext, ToolContext } from "../context.js";
import type { ToolAckResult } from "../registry.js";
import type { SubmitDeductionRoundArgs } from "../schemas/index.js";

type CandidateArgs = SubmitDeductionRoundArgs["candidates"][number];

export type SubmitDeductionRoundResult = ToolAckResult<DeductionRoundRow>;

export function runSubmitDeductionRound(ctx: ToolContext, args: SubmitDeductionRoundArgs): SubmitDeductionRoundResult {
  const deduction = requireDeductionContext(ctx);
  validateCandidates(args.candidates, deduction.params.chapter_count);
  if (getDeductionSession(ctx.db, deduction.sessionId) === null) {
    throw new Error(`推演不存在（session_id=${deduction.sessionId}）——提交工具只写已存在的推演`);
  }

  return withTransaction(ctx.db, () => {
    const existing = listDeductionRounds(ctx.db, deduction.sessionId);
    if (deduction.replaceRoundId !== undefined) {
      assertReplaceableRound(existing, deduction.replaceRoundId);
    }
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

function requireDeductionContext(ctx: ToolContext): DeductionToolContext {
  const deduction = ctx.deduction;
  if (deduction === undefined) {
    throw new Error(
      "submit_deduction_round 只应在推演会话里调用：ToolContext.deduction 缺失（装配错误——服务端应在推演请求的 ToolContext 上注入 sessionId / params）",
    );
  }
  return deduction;
}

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

function ackText(row: DeductionRoundRow, roundOrdinal: number): string {
  return (
    `已提交 ${row.candidates.length} 条候选（第 ${roundOrdinal} 轮，round_id=${row.id}）。` +
    "候选正文已随工具结果下发给界面，本条结果不再复述：不要重发候选、也不要假设作者已选中任何一条。"
  );
}