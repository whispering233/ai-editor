// 内核提示词覆盖常量（契约见 docs/design/20-context.md §1.1）
//
// 四份内核提示词（小说 / 练习 / 剧情推演 / 行内补全）= **内置代码常量 + 可选整份覆盖**。
// 覆盖文件的键 / 标签 / 单项上限在本文件**单一定义**：客户端（Segmented 标签与字数计数）
// 与服务端（zod 校验 / 文件解析）都从这里取，不得各写一份。
//
// 键是**用户语言里的四份提示词**，不按装配轴命名：`novel` / `practice` 对应工作区类型（kind），
// `deduction` / `completion` 对应会话用途（purpose）。两条轴 → 键的映射只在 agent 包
// （`SessionPurpose` 只活在那里），不放进 shared——否则 shared 要反向依赖 agent 的类型。

/** 四份内核提示词的键（顺序 = 调试页 Segmented 的显示顺序） */
export const PROMPT_KEYS = ["novel", "practice", "deduction", "completion"] as const;

/** 提示词键 */
export type PromptKey = (typeof PROMPT_KEYS)[number];

/** 键 → 调试页标签（用户语言；不出现 kind / purpose 这类程序设计语义） */
export const PROMPT_KEY_LABELS: Record<PromptKey, string> = {
  novel: "小说",
  practice: "练习",
  deduction: "剧情推演",
  completion: "行内补全",
};

/**
 * 单项覆盖的字长上限（字符）：`~/.ai-editor/prompts.json` 的每一份提示词。
 *
 * 超限即 400 不落盘。提示词是请求前缀里最贵的一段（**每轮**都发），无上限就等于让用户
 * 拆掉成本保险丝（见 `docs/design/config.md`「可配 / 不可配边界」的判据）。
 * 内置四份都在千余字量级，这里留出数倍改写余量即可，不是「越长越好」的调参位。
 */
export const MAX_PROMPT_OVERRIDE_CHARS = 8000;
