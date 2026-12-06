// 检索（命令面板）的数值单源：查询长度与每组返回上限
//
// `SEARCH_LIMIT_MAX` 必须 ≤ tools 的 `MAX_MANUSCRIPT_SEARCH_HITS`（正文工具单页上限）；
// shared 不能依赖 tools（依赖方向相反），这层关系由 server 侧测试断言。
// 契约见 `docs/api/170-api-search.md`。
export const SEARCH_QUERY_MAX_CHARS = 100;

/** 每组返回上限的缺省值 / 上限（条） */
export const SEARCH_LIMIT_DEFAULT = 8;
export const SEARCH_LIMIT_MAX = 20;
