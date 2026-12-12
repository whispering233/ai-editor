import { Type, type Static } from "@earendil-works/pi-ai";
import {
  ANNOTATION_BODY_MAX_CHARS,
  ANNOTATION_MAX_PER_SUBMISSION,
  ANNOTATION_QUOTE_MAX_CHARS,
  ANNOTATION_TOOL_KINDS,
} from "@whispering233/ai-editor-shared";
import { stringEnum } from "./helpers.js";

const annotationItemArgsSchema = Type.Object(
  {
    kind: stringEnum(ANNOTATION_TOOL_KINDS),
    quote: Type.String({
      minLength: 1,
      maxLength: ANNOTATION_QUOTE_MAX_CHARS,
      description: "本章正文里你确实读到的原句（逐字，不要改写、不要跨段）",
    }),
    body: Type.String({
      minLength: 1,
      maxLength: ANNOTATION_BODY_MAX_CHARS,
      description: "一句话意见（指出问题或改写建议，不要复述原句）",
    }),
  },
  { additionalProperties: false },
);

export const submitAnnotationsArgsSchema = Type.Object(
  {
    items: Type.Array(annotationItemArgsSchema, {
      minItems: 1,
      maxItems: ANNOTATION_MAX_PER_SUBMISSION,
    }),
  },
  { additionalProperties: false },
);

export type SubmitAnnotationsArgs = Static<typeof submitAnnotationsArgsSchema>;
