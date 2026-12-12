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