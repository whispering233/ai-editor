// 参数面板的表单模型（`lib/deduction-params`）单测：契约 = DESIGN.md `deduction-page`「参数面板」+
// shared `DeductionParams`（`.strict()`：多键 400，所以「不约束」只能靠删键表达）。
//
// 覆盖：章数档位落在常量区间、三格标签的留空 / 预填与去重、必含要素按 `type:id` 去重、
// 目标与禁忌的 trim / 删键、两个下拉的「由 AI 自定」档反解。
import { describe, expect, it } from "vitest";
import {
  DEDUCTION_CHAPTER_COUNT_MAX,
  DEDUCTION_CHAPTER_COUNT_MIN,
  DEDUCTION_CANDIDATES_PER_ROUND,
} from "@whispering233/ai-editor-shared";
import {
  DEDUCTION_LABEL_SLOT_COUNT,
  DEDUCTION_TENSION_OPTIONS,
  deductionChapterCountOptions,
  deductionParamsForm,
  deductionParamsFromForm,
  entityRefKey,
  entityRefsFromKeys,
  functionFromSegmentValue,
  tensionFromSegmentValue,
  type DeductionParamsForm,
} from "./deduction-params";

/** 空表单（面板打开时的形态；章数取下界） */
function emptyForm(overrides: Partial<DeductionParamsForm> = {}): DeductionParamsForm {
  return {
    premise: "",
    chapterCount: DEDUCTION_CHAPTER_COUNT_MIN,
    goal: "",
    mustInclude: [],
    forbidden: "",
    labels: Array.from({ length: DEDUCTION_LABEL_SLOT_COUNT }, () => ""),
    ...overrides,
  };
}

describe("章数档位：只在常量区间内", () => {
  it("档位 = MIN..MAX 的每一个整数（首尾即常量本身）", () => {
    const options = deductionChapterCountOptions();
    expect(options[0]).toBe(DEDUCTION_CHAPTER_COUNT_MIN);
    expect(options[options.length - 1]).toBe(DEDUCTION_CHAPTER_COUNT_MAX);
    expect(options).toHaveLength(DEDUCTION_CHAPTER_COUNT_MAX - DEDUCTION_CHAPTER_COUNT_MIN + 1);
  });

  it("格数 = 候选数（三格标签与三条候选一一对应）", () => {
    expect(DEDUCTION_LABEL_SLOT_COUNT).toBe(DEDUCTION_CANDIDATES_PER_ROUND);
  });
});

describe("三格走向标签：留空 = null、填了 = trim 后的原标签", () => {
  it("三格全留空 → [null, null, null]（= 让 AI 自定）", () => {
    expect(deductionParamsFromForm(emptyForm()).labels).toEqual([null, null, null]);
  });

  it("只填第 1、3 格 → 中间那格仍是 null（混合标签只改一格的基础）", () => {
    const params = deductionParamsFromForm(
      emptyForm({ labels: ["正面冲突", "", "孤注一掷"] }),
    );
    expect(params.labels).toEqual(["正面冲突", null, "孤注一掷"]);
  });

  it("标签 trim；同一标签占两格 → 后一格降级为 null（三格对应三条候选，重复会让对照失效）", () => {
    expect(deductionParamsFromForm(emptyForm({ labels: ["  缓和 ", "缓和", "缓 和"] })).labels).toEqual([
      "缓和",
      null,
      "缓 和",
    ]);
  });

  it("预填（参数 → 表单 → 参数）保持形状，并把重复标签降级为空输入框", () => {
    const form = deductionParamsForm({
      chapter_count: 3,
      premise: "  少年在末世醒来 ",
      labels: ["正面冲突", "正面冲突", null],
    });
    expect(form.labels).toEqual(["正面冲突", "", ""]);
    expect(form.premise).toBe("  少年在末世醒来 "); // 表单保留原样，提交时才 trim
    expect(deductionParamsFromForm(form).labels).toEqual(["正面冲突", null, null]);
    expect(deductionParamsFromForm(form).premise).toBe("少年在末世醒来");
  });
});

describe("其余参数：填了才传（空串 / 空数组 = 删键）", () => {
  it("全空 → 只有 chapter_count 与 labels 两个必填键", () => {
    expect(deductionParamsFromForm(emptyForm())).toEqual({
      chapter_count: DEDUCTION_CHAPTER_COUNT_MIN,
      labels: [null, null, null],
    });
  });

  it("故事前提 trim 后提交；纯空白 = 不传键", () => {
    expect(deductionParamsFromForm(emptyForm({ premise: "  少年在末世醒来  " }))).toMatchObject({
      premise: "少年在末世醒来",
    });
    expect(deductionParamsFromForm(emptyForm({ premise: "   " }))).not.toHaveProperty("premise");
  });

  it("目标 / 禁忌 trim 后提交；纯空白 = 不约束", () => {
    expect(
      deductionParamsFromForm(emptyForm({ goal: "  让他付出代价 ", forbidden: " 不要用失忆梗 " })),
    ).toMatchObject({ goal: "让他付出代价", forbidden: "不要用失忆梗" });
    expect(
      deductionParamsFromForm(emptyForm({ goal: "   ", forbidden: "  " })),
    ).not.toHaveProperty("goal");
    expect(
      deductionParamsFromForm(emptyForm({ goal: "   ", forbidden: "  " })),
    ).not.toHaveProperty("forbidden");
  });

  it("必含要素按 type:id 去重，顺序保持第一次出现", () => {
    const form = emptyForm({
      mustInclude: [
        { type: "character", id: "char-1" },
        { type: "character", id: "char-1" },
        { type: "hook", id: "hk-1" },
      ],
    });
    expect(deductionParamsFromForm(form).must_include).toEqual([
      { type: "character", id: "char-1" },
      { type: "hook", id: "hk-1" },
    ]);
  });

  it("参数 → 表单：缺失的键回落空态（缺省 = 不约束，不是空值语义）", () => {
    expect(deductionParamsForm({ chapter_count: 2, labels: [null, null, null] })).toEqual({
      premise: "",
      chapterCount: 2,
      goal: "",
      mustInclude: [],
      forbidden: "",
      tension: undefined,
      function: undefined,
      labels: ["", "", ""],
    });
  });
});

describe("下拉档位：'由 AI 自定' 档反解为 undefined（不传该键）", () => {
  it("首档就是「由 AI 自定」的空值档，其后按枚举声明序", () => {
    expect(DEDUCTION_TENSION_OPTIONS[0]?.value).toBe("");
    expect(DEDUCTION_TENSION_OPTIONS).toHaveLength(1 + 3);
  });

  it("空值 / 非法值 → undefined；枚举值原样返回", () => {
    expect(tensionFromSegmentValue("")).toBeUndefined();
    expect(tensionFromSegmentValue("unknown")).toBeUndefined();
    expect(tensionFromSegmentValue("high")).toBe("high");
    expect(functionFromSegmentValue("")).toBeUndefined();
    expect(functionFromSegmentValue("turn")).toBe("turn");
  });
});

describe("实体引用的键编解码", () => {
  it("type:id 自描述；不在已知表里的键（实体已删）丢弃", () => {
    const known = [{ type: "character", id: "char-1" } as const];
    const keys = [entityRefKey(known[0]), "hook:hk-missing"];
    expect(entityRefsFromKeys(keys, known)).toEqual(known);
  });
});