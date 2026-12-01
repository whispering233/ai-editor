// 推演参数面板的表单模型（纯函数，组件只做编排）：契约 = DESIGN.md `deduction-page`「参数面板」，
// 字段语义 = shared `DeductionParams`（随轮落档，**不写 localStorage**：它是轮次快照，属于数据不属于偏好）。
//
// 表单与请求体的差异只有三处，全部收在这一层：
// - `undefined` vs 空串：请求体里「不约束」= **不传该键**（`deductionParamsSchema` 的 `.strict()` 不接受多余键，
//   也不接受 `null`），而输入框 / 下拉的空态是空串 ⇒ `deductionParamsFromForm` 负责删键；
// - 三格走向标签是**定长元组**（每格可为 `null`），而表单是三个字符串输入框；
// - 冲突强度 / 结构功能在 `Segmented` 里要有一个「由 AI 自定」档（`Segmented` 的 value 不接受 `undefined`）。
//
// 「禁忌」是作者写的**一句话**（不是实体排除清单，见 `MAX_DEDUCTION_FORBIDDEN_CHARS` 的注释）：
// 表单直接是自由文本，提交时 trim，空串删键。
//
// 三格标签的「预填去重」：三格 = 三条候选的走向标签（一一对应），同一标签占两格会让两条候选同调，
// 对照就失效 ⇒ 预填与提交时后出现的重复标签降级为 `null`（= 由 AI 自定）。降级在**表单上可见**
// （那一格变成空输入框），不是静默丢掉约束。
import type {
  ChapterFunction,
  ChapterTension,
  DeductionEntityRef,
  DeductionParams,
} from "@whispering233/ai-editor-shared";
import {
  CHAPTER_FUNCTIONS,
  CHAPTER_FUNCTION_LABEL,
  CHAPTER_TENSIONS,
  CHAPTER_TENSION_LABEL,
  DEDUCTION_CANDIDATES_PER_ROUND,
  DEDUCTION_CHAPTER_COUNT_MAX,
  DEDUCTION_CHAPTER_COUNT_MIN,
} from "@whispering233/ai-editor-shared";

/** 三格走向标签的格数：一格对一条候选（候选数固定 = `DEDUCTION_CANDIDATES_PER_ROUND`） */
export const DEDUCTION_LABEL_SLOT_COUNT = DEDUCTION_CANDIDATES_PER_ROUND;

/**
 * 本轮章数档位：上下界派生自 shared 常量（页面 / 组件不得写数字）。
 * `Segmented` 的档位与请求体上限是同一个数，改常量即改两侧。
 */
export function deductionChapterCountOptions(): number[] {
  const options: number[] = [];
  for (let count = DEDUCTION_CHAPTER_COUNT_MIN; count <= DEDUCTION_CHAPTER_COUNT_MAX; count += 1) {
    options.push(count);
  }
  return options;
}

/** 参数面板的草稿（受控组件状态） */
export interface DeductionParamsForm {
  /** 故事前提（仅空卷根轮显示；空串 = 未填写） */
  premise: string;
  /** 本轮章数（`DEDUCTION_CHAPTER_COUNT_MIN`..`DEDUCTION_CHAPTER_COUNT_MAX`） */
  chapterCount: number;
  /** 本轮目标（自由文本；空串 = 不约束） */
  goal: string;
  /** 必含要素（实体多选；空数组 = 不约束） */
  mustInclude: DeductionEntityRef[];
  /** 禁忌（作者写的一句话；空串 = 不约束） */
  forbidden: string;
  /** 冲突强度；`undefined` = 由 AI 自定 */
  tension?: ChapterTension;
  /** 结构功能；`undefined` = 由 AI 自定 */
  function?: ChapterFunction;
  /** 三格走向标签（长度 = `DEDUCTION_LABEL_SLOT_COUNT`；空串 = 由 AI 自定） */
  labels: string[];
}

/** 实体引用 → Select 的选项值（`type:id`，自描述：选项列表里没有的旧引用也不会被读成别的类型） */
export function entityRefKey(ref: DeductionEntityRef): string {
  return `${ref.type}:${ref.id}`;
}

/** Select 选项值 → 实体引用；已知表里没有的键（实体已删 / 脏值）丢弃，不猜类型 */
export function entityRefsFromKeys(
  keys: readonly string[],
  known: readonly DeductionEntityRef[],
): DeductionEntityRef[] {
  const byKey = new Map(known.map((ref) => [entityRefKey(ref), ref]));
  const seen = new Set<string>();
  const refs: DeductionEntityRef[] = [];
  for (const key of keys) {
    const ref = byKey.get(key);
    if (ref === undefined || seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}

/**
 * 三格标签：逐格 trim，空串 → `null`，重复标签（后出现的那几格）→ `null`（见文件头「预填去重」）。
 * 超出格数的输入直接忽略（表单恒三格）。
 */
export function deductionLabelsFromForm(slots: readonly string[]): DeductionParams["labels"] {
  const seen = new Set<string>();
  const picked: (string | null)[] = [];
  for (let i = 0; i < DEDUCTION_LABEL_SLOT_COUNT; i += 1) {
    const label = (slots[i] ?? "").trim();
    if (label === "" || seen.has(label)) {
      picked.push(null);
      continue;
    }
    seen.add(label);
    picked.push(label);
  }
  return [picked[0] ?? null, picked[1] ?? null, picked[2] ?? null];
}

/** 参数 → 表单（首次 = `defaultDeductionParams()`；面板再开 = 已保存的那份） */
export function deductionParamsForm(params: DeductionParams): DeductionParamsForm {
  return {
    premise: params.premise ?? "",
    chapterCount: params.chapter_count,
    goal: params.goal ?? "",
    mustInclude: params.must_include ?? [],
    forbidden: params.forbidden ?? "",
    tension: params.tension,
    function: params.function,
    // 预填这一侧也过去重：上一轮三格同标签时，表单如上显示两格空（可见，不是静默）
    labels: deductionLabelsFromForm(params.labels.map((label) => label ?? "")).map(
      (label) => label ?? "",
    ),
  };
}

/** 表单 → 参数（「不约束」= 不传键；三格恒传） */
export function deductionParamsFromForm(form: DeductionParamsForm): DeductionParams {
  const premise = form.premise.trim();
  const goal = form.goal.trim();
  const forbidden = form.forbidden.trim();
  const mustInclude = entityRefsFromKeys(
    form.mustInclude.map(entityRefKey),
    form.mustInclude,
  );
  return {
    chapter_count: form.chapterCount,
    ...(premise === "" ? {} : { premise }),
    ...(goal === "" ? {} : { goal }),
    ...(mustInclude.length === 0 ? {} : { must_include: mustInclude }),
    ...(forbidden === "" ? {} : { forbidden }),
    ...(form.tension === undefined ? {} : { tension: form.tension }),
    ...(form.function === undefined ? {} : { function: form.function }),
    labels: deductionLabelsFromForm(form.labels),
  };
}

/** `Segmented` 的「由 AI 自定」档值（`Segmented` 的 value 不接受 `undefined`） */
export const DEDUCTION_UNSET_OPTION_VALUE = "";

/** 冲突强度档位（首档 = 由 AI 自定；其后按 `CHAPTER_TENSIONS` 声明序，标签取自 shared） */
export const DEDUCTION_TENSION_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: DEDUCTION_UNSET_OPTION_VALUE, label: "由 AI 自定" },
  ...CHAPTER_TENSIONS.map((tension) => ({ value: tension, label: CHAPTER_TENSION_LABEL[tension] })),
];

/** 结构功能档位（口径同冲突强度） */
export const DEDUCTION_FUNCTION_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: DEDUCTION_UNSET_OPTION_VALUE, label: "由 AI 自定" },
  ...CHAPTER_FUNCTIONS.map((item) => ({ value: item, label: CHAPTER_FUNCTION_LABEL[item] })),
];

/** 段值 → `ChapterTension`；「由 AI 自定」档 / 非法值 → `undefined`（= 不传该键） */
export function tensionFromSegmentValue(value: string): ChapterTension | undefined {
  return (CHAPTER_TENSIONS as readonly string[]).includes(value)
    ? (value as ChapterTension)
    : undefined;
}

/** 段值 → `ChapterFunction`；「由 AI 自定」档 / 非法值 → `undefined` */
export function functionFromSegmentValue(value: string): ChapterFunction | undefined {
  return (CHAPTER_FUNCTIONS as readonly string[]).includes(value)
    ? (value as ChapterFunction)
    : undefined;
}