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

export const DEDUCTION_LABEL_SLOT_COUNT = DEDUCTION_CANDIDATES_PER_ROUND;

export function deductionChapterCountOptions(): number[] {
  const options: number[] = [];
  for (let count = DEDUCTION_CHAPTER_COUNT_MIN; count <= DEDUCTION_CHAPTER_COUNT_MAX; count += 1) {
    options.push(count);
  }
  return options;
}

export interface DeductionParamsForm {
  premise: string;
  chapterCount: number;
  goal: string;
  mustInclude: DeductionEntityRef[];
  forbidden: string;
  tension?: ChapterTension;
  function?: ChapterFunction;
  labels: string[];
}

export function entityRefKey(ref: DeductionEntityRef): string {
  return `${ref.type}:${ref.id}`;
}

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

export function deductionParamsForm(params: DeductionParams): DeductionParamsForm {
  return {
    premise: params.premise ?? "",
    chapterCount: params.chapter_count,
    goal: params.goal ?? "",
    mustInclude: params.must_include ?? [],
    forbidden: params.forbidden ?? "",
    tension: params.tension,
    function: params.function,
    labels: deductionLabelsFromForm(params.labels.map((label) => label ?? "")).map(
      (label) => label ?? "",
    ),
  };
}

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

export const DEDUCTION_UNSET_OPTION_VALUE = "";

export const DEDUCTION_TENSION_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: DEDUCTION_UNSET_OPTION_VALUE, label: "由 AI 自定" },
  ...CHAPTER_TENSIONS.map((tension) => ({ value: tension, label: CHAPTER_TENSION_LABEL[tension] })),
];

export const DEDUCTION_FUNCTION_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: DEDUCTION_UNSET_OPTION_VALUE, label: "由 AI 自定" },
  ...CHAPTER_FUNCTIONS.map((item) => ({ value: item, label: CHAPTER_FUNCTION_LABEL[item] })),
];

export function tensionFromSegmentValue(value: string): ChapterTension | undefined {
  return (CHAPTER_TENSIONS as readonly string[]).includes(value)
    ? (value as ChapterTension)
    : undefined;
}

export function functionFromSegmentValue(value: string): ChapterFunction | undefined {
  return (CHAPTER_FUNCTIONS as readonly string[]).includes(value)
    ? (value as ChapterFunction)
    : undefined;
}