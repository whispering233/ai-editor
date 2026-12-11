// 工具参数 schema：段落批注域——**本文件是 `submit_annotations` 入参的唯一事实源**（shared 刻意不放工具 schema，客户机不打包工具参数，同其它域）。口径见 docs/design/95-annotations.md §3.3。
// 只有 `items`：**章 id 不由模型传**（来自服务端注入的 `context.annotation_review`）；`kind` 枚举 = shared `ANNOTATION_TOOL_KINDS`（`general` 只给旧数据，不在枚举）；条数与长度上限插值自 shared 常量（数值单源）；「quote 是正文子串 / 落在同一块内」schema 表达不了，由 `run` 校验。

import { Type, type Static } from "@earendil-works/pi-ai";
import {
  ANNOTATION_BODY_MAX_CHARS,
  ANNOTATION_MAX_PER_SUBMISSION,
  ANNOTATION_QUOTE_MAX_CHARS,
  ANNOTATION_TOOL_KINDS,
} from "@whispering233/ai-editor-shared";
import { stringEnum } from "./helpers.js";

/** 单条批注入参 */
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

/** `submit_annotations` 入参 */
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
