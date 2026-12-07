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
