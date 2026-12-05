// 人物正文提及的数值单源（契约 = docs/api/30-api-entity.md「GET /api/v1/entity/character/:id/mentions」）
//
// 只服务**提及索引**的展示与扫描：默认 / 上限章数、每章摘录条数、摘录上下文宽度。
// `MIN_ENTITY_WORD_LENGTH` 同时服务小说分析的实体词典（短词不入典）与提及索引的 `indexable`
// 判据——两处共用同一门槛，不要各写一份数字。

/** 章列表默认返回条数（客户端首屏一页） */
export const MENTION_DEFAULT_CHAPTER_LIMIT = 50;

/** 章列表每页上限（越界 → 服务端 400，不在服务端夹逼） */
export const MENTION_MAX_CHAPTER_LIMIT = 200;

/** 每章最多返回几条摘录片段 */
export const MENTION_SNIPPETS_PER_CHAPTER = 3;

/** 每条摘录在命中位置前后各保留多少个字符 */
export const MENTION_SNIPPET_CONTEXT_CHARS = 40;

/**
 * 实体词典的最小词长（字符）：短于该值的词不入词典。
 *
 * 单字实体名在小说分析的清洗里本来就会被丢弃，入典也无法生效；提及索引同样不索引单字
 * （正文里「是 / 的」这类单字误报过高）。两个词都短于该值 → 人物 `indexable:false`。
 */
export const MIN_ENTITY_WORD_LENGTH = 2;