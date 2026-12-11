// 工具参数 schema：剧情推演候选提交域——**本文件是 `submit_deduction_round` 入参的唯一事实源**（shared 刻意不放工具 schema）。与 `query/deduction.ts` 的**推演边界标记**只读不是一回事。口径见 docs/api/140-api-deduction.md「提交工具」。
// 候选数**恰好** `DEDUCTION_CANDIDATES_PER_ROUND`（不补齐不截断）；`additionalProperties: false` ⇒ 模型给 `id` / `ord` 被参数校验挡掉（服务端生成 / 按数组序归一）；每份候选的章数十界 = `DEDUCTION_CHAPTER_COUNT_MAX`，本轮上界 `params.chapter_count` 来自每请求上下文、schema 表达不了，由 `run` 校验；`tags` 校验单源 = shared `nodeTagsSchema`。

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

/** 候选里的一章（字段集 = 大纲章的既有字段，不新增枚举）：`title` / `summary` 必填， `function` / `tension` 复用章枚举，
 * `tags` 为剧情线标签（上限校验见 `run`）。 */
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

/** submit_deduction_round 入参：只有 `candidates`——推演的轮次身份（`sessionId` / `parentCandidateId` / `replaceRoundId` / `params`）
 * 来自 `ToolContext.deduction`（服务端注入），**不是模型能传的参数**。 */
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