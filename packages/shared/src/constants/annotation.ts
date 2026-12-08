// 段落批注的数值与枚举单源（契约 = docs/design/95-annotations.md、docs/api/190-api-annotations.md）
//
// 只放「跨包共用」的那几个值：状态枚举（db 守卫 / REST schema / 客户端渲染 / 工具写入口
// 都必须认同一份）、以及写入侧的两条文本上限与单轮条数上限。
// **位置不在本文件**：锚点是 AI 给的引用原句，位置由客户端按当前文档现算（派生值，不入库）。

/**
 * 批注状态（三态，缺省 `open`）：`resolved` = 作者认为已改好、`dismissed` = 不采纳。
 * 两向可逆（点错可退回 `open`）；没有第四态（不做「已回复」「已归档」）。
 */
export const ANNOTATION_STATUSES = ["open", "resolved", "dismissed"] as const;

/** 批注状态（从常量派生，勿手写联合） */
export type AnnotationStatus = (typeof ANNOTATION_STATUSES)[number];

/**
 * 批注意见类型（4 类 + `general`）：4 类由 AI 在提交时选，`general` = 未分类，
 * **只给旧数据与异常兜底**（工具枚举不含它）。列无 CHECK ⇒ 以后加类型只改本文件与文案，不需要迁移。
 */
export const ANNOTATION_KINDS = ["structure", "character", "dialogue", "prose", "general"] as const;

/** 批注意见类型（从常量派生，勿手写联合） */
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

/** 模型可选的类型（不含 `general`）：工具 schema 与注入段的类型目录都消费这一份 */
export const ANNOTATION_TOOL_KINDS = ["structure", "character", "dialogue", "prose"] as const;

/** 工具可选类型（从常量派生） */
export type AnnotationToolKind = (typeof ANNOTATION_TOOL_KINDS)[number];

/** 类型 → 中文文案（工具提示词 / 抽屉 chip / 筛选行共用；不要在客户端另写一份） */
export const ANNOTATION_KIND_LABELS: Record<AnnotationKind, string> = {
  structure: "结构与节奏",
  character: "人物与动机",
  dialogue: "对话",
  prose: "句子与文笔",
  general: "未分类",
};

/** 单次工具调用的条数上限（超出 → 抛错，不做静默截断：截断会让模型以为都写进去了） */
export const ANNOTATION_MAX_PER_SUBMISSION = 10;

/**
 * `quote`（AI 引用的原句）长度上限。
 * 上限存在的理由：它是**锚点**不是摘录——引整段会让客户端匹配成本与高亮面积都失真。
 */
export const ANNOTATION_QUOTE_MAX_CHARS = 200;

/**
 * 客户端做锚点匹配时的最小 `quote` 长度：太短的串（如一个「他」）会在正文里命中多处，
 * 高亮到错误段落比不高亮更糟 ⇒ 短于该值一律按 orphan 处理。
 */
export const ANNOTATION_QUOTE_MIN_MATCH_CHARS = 4;

/** 意见正文长度上限（一句话；超出 → 服务端 400 / 工具抛错，不在服务端夹逼） */
export const ANNOTATION_BODY_MAX_CHARS = 500;
