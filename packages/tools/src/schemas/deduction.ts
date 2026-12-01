// 工具参数 schema：剧情推演域（submit_deduction_round，2026-11）
//
// 术语区分：本域 = 剧情推演的**候选提交**（deduction_rounds）；
// `query/deduction.ts` 与 `schemas/index.ts` 的 `getDeductionMarksArgsSchema` 是**推演边界标记**只读，不是一回事。
//
// **本文件是 `submit_deduction_round` 入参的唯一事实源**（shared 里刻意不放工具 schema，
// 客户机不打包工具参数，见 docs/api/140-api-deduction.md「提交工具」）。
//
// 口径：
// - 候选数**恰好** `DEDUCTION_CANDIDATES_PER_ROUND` 条（多一条 / 少一条都是参数校验失败，服务端不补齐不截断）
// - 候选对象 `additionalProperties: false` ⇒ 模型给 `id` / `ord` 会被参数校验直接挡掉
//   （这两个值由服务端生成 / 按数组序归一）
// - 每份候选的章数静态上界 = `DEDUCTION_CHAPTER_COUNT_MAX`；**本轮上界 `params.chapter_count`
//   是每请求上下文**，schema 表达不了，由 `run` 校验
// - 长度上限全部插值自 shared 常量；`tags` 的条数与单字长度**不在这里复述**——
//   校验单源是 shared `nodeTagsSchema`，由 `run` 直接用同一份 schema 校验

import { Type, type Static } from "@earendil-works/pi-ai";
import {
  CHAPTER_FUNCTIONS,
  CHAPTER_TENSIONS,
  DEDUCTION_CANDIDATES_PER_ROUND,
  DEDUCTION_CHAPTER_COUNT_MAX,
  DEDUCTION_CHAPTER_COUNT_MIN,
  MAX_DEDUCTION_LABEL_CHARS,
  MAX_NODE_SUMMARY_CHARS,
  MAX_NODE_TITLE_CHARS,
} from "@whispering233/ai-editor-shared";
import { stringEnum } from "./helpers.js";

/**
 * 候选里的一章（字段集 = 大纲章的既有字段，不新增枚举）：`title` / `summary` 必填，
 * `function` / `tension` 复用章枚举，`tags` 为剧情线标签（上限校验见 `run`）。
 */
const deductionChapterArgsSchema = Type.Object(
  {
    title: Type.String({ minLength: 1, maxLength: MAX_NODE_TITLE_CHARS }),
    summary: Type.String({ maxLength: MAX_NODE_SUMMARY_CHARS }),
    function: Type.Optional(stringEnum(CHAPTER_FUNCTIONS)),
    tension: Type.Optional(stringEnum(CHAPTER_TENSIONS)),
    tags: Type.Optional(Type.Array(Type.String())),
  },
  { additionalProperties: false },
);

/** 一份候选 = 走向标签 + 有序章骨架（`id` / `ord` 不接受——见文件头） */
const deductionCandidateArgsSchema = Type.Object(
  {
    label: Type.String({ minLength: 1, maxLength: MAX_DEDUCTION_LABEL_CHARS }),
    chapters: Type.Array(deductionChapterArgsSchema, {
      minItems: DEDUCTION_CHAPTER_COUNT_MIN,
      maxItems: DEDUCTION_CHAPTER_COUNT_MAX,
    }),
  },
  { additionalProperties: false },
);

/**
 * submit_deduction_round 入参：只有 `candidates`——推演的轮次身份
 * （`sessionId` / `parentCandidateId` / `replaceRoundId` / `params`）来自
 * `ToolContext.deduction`（服务端注入），**不是模型能传的参数**。
 */
export const submitDeductionRoundArgsSchema = Type.Object(
  {
    candidates: Type.Array(deductionCandidateArgsSchema, {
      minItems: DEDUCTION_CANDIDATES_PER_ROUND,
      maxItems: DEDUCTION_CANDIDATES_PER_ROUND,
    }),
  },
  { additionalProperties: false },
);

export type SubmitDeductionRoundArgs = Static<typeof submitDeductionRoundArgsSchema>;