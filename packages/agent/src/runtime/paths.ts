// pi 运行时：路径解析（项目目录 vs pi agent dir）
//
// 会话文件落**项目目录**（随书移动/备份天然携带），模型/凭据/参数落 pi agent dir。
// 两个位置都由本模块给出，避免调用方自行拼接路径（路径只出一处）。

import { join, resolve } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
// 运行时常量只在 schemas 子路径（根入口是 type-only barrel）；单一事实源 = shared types/api.ts
import { AGENTS_FILE_NAME } from "@whispering233/ai-editor-shared/schemas";
// 会话类型是**类型**（不是运行时常量）⇒ 从根入口取；运行时常量走 `/schemas`（见上注）
import type { ContextSessionType } from "@whispering233/ai-editor-shared";

/** 项目内会话目录名（纯本地目录：不进备份/导出/云端；server 侧遗留白名单与恢复口径共用同一常量） */
export const SESSIONS_DIR_NAME = "sessions";

/**
 * 推演一次性会话的子目录名（`<项目根>/sessions/deduction`）。
 * **子目录 ⇒ pi 的会话发现不递归**（`SessionManager.list` → `listSessionsFromDir` 只 `readdir` 一层）
 * ⇒ 这些会话自动不进聊天面板列表，同时留盘作「这一轮 AI 看到了什么、产出了什么」的审计记录。
 */
export const DEDUCTION_SESSIONS_DIR_NAME = "deduction";

/**
 * 行内补全一次性会话的子目录名（`<项目根>/sessions/completion`）。
 * 同理是一个子目录 ⇒ 不进聊天面板列表；每次补全一个文件，留盘供调试页回看「这一句到底送了啥」
 *（调优闭环，见 docs/design/90-inline-completion.md §9）。
 */
export const COMPLETION_SESSIONS_DIR_NAME = "completion";

/** 项目规则文件名（唯一持久化上下文通道；读取只认项目根这一个文件。re-export shared 的单一事实源） */
export { AGENTS_FILE_NAME };

/** pi agent dir（回退到 pi 自身的解析：`PI_CODING_AGENT_DIR` → `~/.pi/agent`；本仓在启动期把前者指向用户配置目录，调用方仍可覆盖） */
export function resolveAgentDir(override?: string): string {
  return override === undefined ? getAgentDir() : resolve(override);
}

/** 项目内会话目录绝对路径（`<项目根>/sessions`） */
export function projectSessionsDir(projectRoot: string): string {
  return join(resolve(projectRoot), SESSIONS_DIR_NAME);
}

/**
 * 会话类型 → 子目录名（`null` = 直接在 `sessions/` 下）。
 * **唯一映射**：按会话类型派发目录只走这一张表（`sessionDirOf` 与装配期都消费它）。
 * 与 `SessionPurpose` 同名同值但**不互相赋值**：用途是装配轴，类型是 URL 参数。
 */
const SESSIONS_SUBDIR_BY_TYPE: Record<ContextSessionType, string | null> = {
  chat: null,
  deduction: DEDUCTION_SESSIONS_DIR_NAME,
  completion: COMPLETION_SESSIONS_DIR_NAME,
};

/** 按会话类型取目录（chat = `sessions/`，其余 = `sessions/<子目录>`） */
export function sessionsDirOf(projectRoot: string, type: ContextSessionType): string {
  const sub = SESSIONS_SUBDIR_BY_TYPE[type];
  return sub === null ? projectSessionsDir(projectRoot) : join(projectSessionsDir(projectRoot), sub);
}

/**
 * 推演一次性会话目录绝对路径（`<项目根>/sessions/deduction`）：每轮推演一个新会话文件，
 * 不复用聊天会话（推演不是对话，见 docs/design/70-deduction.md §3.1）。
 */
export function projectDeductionSessionsDir(projectRoot: string): string {
  return join(projectSessionsDir(projectRoot), DEDUCTION_SESSIONS_DIR_NAME);
}

/** 项目根 AGENTS.md 绝对路径 */
export function projectAgentsFilePath(projectRoot: string): string {
  return join(resolve(projectRoot), AGENTS_FILE_NAME);
}
