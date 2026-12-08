// 工具参数 schema：段落批注域（submit_annotations，2026-12）
//
// **本文件是 `submit_annotations` 入参的唯一事实源**（shared 里刻意不放工具 schema，客户机不打包
// 工具参数，同其它域）。
//
// 口径（docs/design/95-annotations.md §3.3、docs/api/tool-calling.md「段落批注」）：
// - 只有 `items`：`{ kind, quote, body }[]`。**章 id 不由模型传**——它来自服务端本请求注入的
//   `context.annotation_review`，模型看得见正文却看不到块 id，锚点只能靠引用原句
// - `kind` 必填，枚举 = shared `ANNOTATION_TOOL_KINDS`（4 类；`general` 只给旧数据/兜底，不在枚举）
// - 条数 1..`ANNOTATION_MAX_PER_SUBMISSION`（超出 = 参数校验失败，不静默截断：截断会让模型
//   以为都写进去了）
// - `quote` / `body` 的长度上限全部插值自 shared 常量（数值单源）
// - 「quote 必须是该章正文的子串」与「必须落在同一块内」表达不了在 schema 里，由 `run` 校验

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
