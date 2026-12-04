// 上下文组成报告（调试页「会话上下文」）的数值单源——设计见 docs/design/20-context.md §2.2，
// 契约见 docs/api/160-api-context.md。三个上限各自服务一件事，不要合并：
// 预览（列表里的短文本）/ 轮行数（报告体积）/ 按需全文（单次响应体积）。

/** 报告里每行预览（系统段 / 工具 description / 轮的用户输入）的字符数 */
export const CONTEXT_REPORT_PREVIEW_CHARS = 120;

/** 报告列出的轮数上限（超出只截断**行**，合计仍覆盖当前上下文里的全部轮） */
export const CONTEXT_REPORT_MAX_TURNS = 200;

/** 按需全文端点单次返回的字符上限（超出则截断并置 `truncated`） */
export const CONTEXT_REPORT_TEXT_MAX_CHARS = 100_000;

/** 会话类型（路径参数 `:type`）：聊天会话 / 剧情推演的一次性会话 / 行内补全的一次性会话 */
export const CONTEXT_SESSION_TYPES = ["chat", "deduction", "completion"] as const;

/** 会话类型（见 `CONTEXT_SESSION_TYPES`） */
export type ContextSessionType = (typeof CONTEXT_SESSION_TYPES)[number];

/** 会话类型中文标签（界面分组与徽标用） */
export const CONTEXT_SESSION_TYPE_LABELS: Record<ContextSessionType, string> = {
  chat: "聊天",
  deduction: "剧情推演",
  completion: "行内补全",
};

/** 按需全文的种类（`kind` 查询参数） */
export const CONTEXT_TEXT_KINDS = ["section", "tool", "turn", "summary"] as const;

/** 按需全文的种类（见 `CONTEXT_TEXT_KINDS`） */
export type ContextTextKind = (typeof CONTEXT_TEXT_KINDS)[number];
