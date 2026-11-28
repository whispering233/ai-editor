// 剧情推演 schema 测试（docs/api/140-api-deduction.md 的硬约定逐条落地）：
// 候选数固定、起点必须是判别联合、请求体拒绝未知键、三格标签是定长元组、章数在常量区间内。
import { describe, expect, it } from "vitest";
import {
  DEDUCTION_CANDIDATES_PER_ROUND,
  DEDUCTION_CHAPTER_COUNT_MAX,
  DEDUCTION_CHAPTER_COUNT_MIN,
} from "../constants/deduction.js";
import {
  deductionAnchorSchema,
  deductionParamsSchema,
  deductionSessionCreateReqSchema,
  deductionSessionCreateResSchema,
  submitDeductionRoundInputSchema,
} from "./deduction.js";
import { chatSendReqSchema } from "./api.js";

/** 一份合法候选（只有 label + chapters：`id` / `ord` 由服务端生成） */
function candidate(label: string) {
  return {
    label,
    chapters: [{ title: "第1章", summary: "主角推开门", function: "setup", tension: "low", tags: ["主线"] }],
  };
}

/** 三条候选的合法入参 */
function threeCandidates() {
  return {
    candidates: Array.from({ length: DEDUCTION_CANDIDATES_PER_ROUND }, (_unused, index) => candidate(`走向${index + 1}`)),
  };
}

/** 合法参数（覆盖全部键）；用 overrides 局部改坏 */
function params(overrides: Record<string, unknown> = {}) {
  return {
    chapter_count: DEDUCTION_CHAPTER_COUNT_MIN,
    goal: "让主角失去退路",
    must_include: [{ type: "character", id: "char-1" }],
    forbidden: [],
    tension: "high",
    function: "turn",
    labels: ["逆转", null, null],
    ...overrides,
  };
}

describe("submit_deduction_round 入参：候选数必须恰好等于 DEDUCTION_CANDIDATES_PER_ROUND", () => {
  it("三条通过", () => {
    expect(submitDeductionRoundInputSchema.safeParse(threeCandidates()).success).toBe(true);
  });

  it("两条 / 四条被拒（不补齐、不截断）", () => {
    const two = { candidates: threeCandidates().candidates.slice(0, DEDUCTION_CANDIDATES_PER_ROUND - 1) };
    const four = { candidates: [...threeCandidates().candidates, candidate("多出来的一条")] };
    expect(submitDeductionRoundInputSchema.safeParse(two).success).toBe(false);
    expect(submitDeductionRoundInputSchema.safeParse(four).success).toBe(false);
  });

  it("候选多给 id / ord 被拒（.strict()：序号与 id 由服务端生成）", () => {
    const withId = threeCandidates();
    Object.assign(withId.candidates[0]!, { id: "dc-1", ord: 0 });
    expect(submitDeductionRoundInputSchema.safeParse(withId).success).toBe(false);
    // 章同样不接受 id / ord
    const chapterWithOrd = threeCandidates();
    Object.assign(chapterWithOrd.candidates[0]!.chapters[0]!, { ord: 0 });
    expect(submitDeductionRoundInputSchema.safeParse(chapterWithOrd).success).toBe(false);
  });
});

describe("DeductionAnchor：判别联合，禁止裸 id", () => {
  it("两种 kind 都通过", () => {
    expect(deductionAnchorSchema.safeParse({ kind: "outline", chapter_id: "ch-1" }).success).toBe(true);
    expect(deductionAnchorSchema.safeParse({ kind: "draft", draft_id: "df-1", chapter_id: "ch-1" }).success).toBe(
      true,
    );
  });

  it("kind=draft 缺 draft_id 被拒（否则提升时无从判断要不要递归上游）", () => {
    expect(deductionAnchorSchema.safeParse({ kind: "draft", chapter_id: "ch-1" }).success).toBe(false);
  });

  it("裸 id（字符串 / 缺 kind / 多余键）被拒", () => {
    expect(deductionAnchorSchema.safeParse("ch-1").success).toBe(false);
    expect(deductionAnchorSchema.safeParse({ chapter_id: "ch-1" }).success).toBe(false);
    expect(deductionAnchorSchema.safeParse({ kind: "outline", chapter_id: "ch-1", draft_id: "df-1" }).success).toBe(
      false,
    );
  });
});

describe("请求体 .strict()：未知键拒绝", () => {
  it("POST /deduction/sessions 合法请求通过", () => {
    const ok = { name: "下一卷怎么走", anchor: { kind: "outline", chapter_id: "ch-1" } };
    expect(deductionSessionCreateReqSchema.safeParse(ok).success).toBe(true);
    expect(deductionSessionCreateResSchema.safeParse({ session: { id: "dd-1", ...ok, roundCount: 0, createdAt: "t", updatedAt: "t" } }).success).toBe(true);
  });

  it("多一个未知键 → 拒绝（请求体一律 strict）", () => {
    const withExtra = {
      name: "下一卷怎么走",
      anchor: { kind: "outline", chapter_id: "ch-1" },
      chapter_count: 3,
    };
    expect(deductionSessionCreateReqSchema.safeParse(withExtra).success).toBe(false);
    // params 同口径
    expect(deductionParamsSchema.safeParse(params({ mode: "append" })).success).toBe(false);
  });

  it("空名 / 超长名被拒（上限 = MAX_DEDUCTION_NAME_CHARS）", () => {
    const anchor = { kind: "outline", chapter_id: "ch-1" };
    expect(deductionSessionCreateReqSchema.safeParse({ name: "   ", anchor }).success).toBe(false);
    expect(deductionSessionCreateReqSchema.safeParse({ name: "长".repeat(101), anchor }).success).toBe(false);
  });
});

describe("DeductionParams.labels：三格定长元组，每格可 null", () => {
  it("[null, null, null] 通过（三格全空 = 让 AI 自定）", () => {
    expect(deductionParamsSchema.safeParse(params({ labels: [null, null, null] })).success).toBe(true);
  });

  it("长度不为 3 被拒", () => {
    expect(deductionParamsSchema.safeParse(params({ labels: [null, null] })).success).toBe(false);
    expect(deductionParamsSchema.safeParse(params({ labels: ["逆转", null, null, "额外"] })).success).toBe(false);
    expect(deductionParamsSchema.safeParse(params({ labels: [] })).success).toBe(false);
  });

  it("缺 labels 被拒（三格是必填形状，缺省用 null 表达）", () => {
    const withoutLabels: Record<string, unknown> = params();
    delete withoutLabels.labels;
    expect(deductionParamsSchema.safeParse(withoutLabels).success).toBe(false);
  });
});

describe("POST /chat 的 context.deduction 接线（推演没有专用生成端点）", () => {
  it("带 session_id + params 通过；parent_candidate_id / replace_round_id 可选", () => {
    const base = { message: "继续推演", context: { deduction: { session_id: "dd-1", params: params() } } };
    expect(chatSendReqSchema.safeParse(base).success).toBe(true);
    expect(
      chatSendReqSchema.safeParse({
        message: "重跑本轮",
        context: {
          deduction: { session_id: "dd-1", parent_candidate_id: "dc-1", replace_round_id: "dr-1", params: params() },
        },
      }).success,
    ).toBe(true);
  });

  it("缺 params / 多未知键 / 缺 session_id 均被拒（推演上下文自身是 .strict()）", () => {
    expect(
      chatSendReqSchema.safeParse({ message: "继续", context: { deduction: { session_id: "dd-1" } } }).success,
    ).toBe(false);
    expect(
      chatSendReqSchema.safeParse({
        message: "继续",
        context: { deduction: { session_id: "dd-1", params: params(), mode: "append" } },
      }).success,
    ).toBe(false);
    expect(chatSendReqSchema.safeParse({ message: "继续", context: { deduction: { params: params() } } }).success).toBe(
      false,
    );
  });
});

describe("DeductionParams.chapter_count：落在常量区间内", () => {
  it("上下界本身通过", () => {
    expect(deductionParamsSchema.safeParse(params({ chapter_count: DEDUCTION_CHAPTER_COUNT_MIN })).success).toBe(true);
    expect(deductionParamsSchema.safeParse(params({ chapter_count: DEDUCTION_CHAPTER_COUNT_MAX })).success).toBe(true);
  });

  it("越界（下界 - 1 / 上界 + 1）被拒", () => {
    expect(deductionParamsSchema.safeParse(params({ chapter_count: DEDUCTION_CHAPTER_COUNT_MIN - 1 })).success).toBe(
      false,
    );
    expect(deductionParamsSchema.safeParse(params({ chapter_count: DEDUCTION_CHAPTER_COUNT_MAX + 1 })).success).toBe(
      false,
    );
  });

  it("非整数被拒", () => {
    expect(deductionParamsSchema.safeParse(params({ chapter_count: 2.5 })).success).toBe(false);
  });
});