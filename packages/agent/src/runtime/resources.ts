// pi 运行时：资源加载选项（本项目对 pi 发现的收窄）
//
// 收窄三件事（见 docs/design/architecture.md「AI 运行时」与 docs/design/config.md）：
// 1. 不加载扩展 —— 项目目录可能来自他人（备份包/共享目录），其中的可执行扩展是安全面而非能力面；
// 2. 不加载技能与提示词模板 —— 工具集固定，多一个资源来源就多一处不可见状态；
// 3. AGENTS.md 只认项目根那一个文件 —— pi 默领会向上遍历祖先目录并读 agent dir，
//    那会把创作根之外（甚至 HOME）的规则悄悄注进对话。

import { existsSync, readFileSync } from "node:fs";
import type { CreateAgentSessionServicesOptions } from "@earendil-works/pi-coding-agent";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import { projectAgentsFilePath } from "./paths.js";
import {
  DEFAULT_SESSION_PURPOSE,
  promptKeyFor,
  resolvePromptText,
  type PromptOverrides,
  type SessionPurpose,
} from "./system-prompt.js";

/** pi 资源加载选项（cwd/agentDir/settingsManager 由 SDK 填充，此处只给行为开关） */
export type ResourceLoaderOptions = NonNullable<CreateAgentSessionServicesOptions["resourceLoaderOptions"]>;

/** 项目根 AGENTS.md 内容（不存在/不可读 → null；读取失败不阻塞会话装配） */
export function readProjectAgentsFile(projectRoot: string): { path: string; content: string } | null {
  const path = projectAgentsFilePath(projectRoot);
  if (!existsSync(path)) return null;
  try {
    return { path, content: readFileSync(path, "utf8") };
  } catch {
    return null;
  }
}

/** 故事前提段的标题（固定文案：同一份前提拼出来的前缀逐字节相同，缓存才不会平白失效） */
const PREMISE_TITLE = "本书的故事前提（作者自述，优先级低于内核规则）：";

/** 一句话主线段的标题（同上：固定文案，且固定排在故事前提之前） */
export const LOGLINE_TITLE = "本书的一句话主线（作者自述，优先级低于内核规则）：";

/**
 * system prompt 组合：**内核提示词 → 一句话主线 → 故事前提**，其余段（项目 AGENTS.md / cwd / addendum）
 * 由 pi 追加。任一为空（缺键 / 清空）⇒ 整段（含标题）不出现：空值不得留下空标题行，
 * 否则「没写」的书与「写了」的书前缀不同却看不出差别。
 * 次序固定（不按有无值重排）——同一份内容拼出来的前缀要逐字节可复现，缓存才不会平白失效。
 */
export function composeSystemPrompt(kernelPrompt: string, logline: string, premise: string): string {
  const loglineText = logline.trim();
  const premiseText = premise.trim();
  const sections = [
    kernelPrompt,
    ...(loglineText === "" ? [] : [`${LOGLINE_TITLE}\n${loglineText}`]),
    ...(premiseText === "" ? [] : [`${PREMISE_TITLE}\n${premiseText}`]),
  ];
  return sections.join("\n\n");
}

/**
 * 资源加载选项：内核提示词作 system prompt 主体 + 只注入项目根 AGENTS.md。
 * 内核提示词按「工作区类型 + 会话用途」取：聊天按 `kind` 分叉（小说版 / 练习版），
 * `deduction` = 推演专用那一份（三份常量同层并列，不拼接）。
 * `promptOverrides` = 书级覆盖（server 每次装配现读后传入）：缺键回落内置，**只改文本、不改工具面**。
 * `logline` / `premise` = 书级故事字段（仅小说工作区由 server 传入）：固定次序追加在内核提示词之后。
 * `agentsFilesOverride` 忽略 pi 的发现结果（祖先目录 + agent dir），只回项目根文件。
 */
export function buildResourceLoaderOptions(
  projectRoot: string,
  kind: WorkspaceKind,
  purpose: SessionPurpose = DEFAULT_SESSION_PURPOSE,
  promptOverrides?: PromptOverrides,
  logline: string = "",
  premise: string = "",
): ResourceLoaderOptions {
  return {
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    systemPrompt: composeSystemPrompt(
      resolvePromptText(promptKeyFor(kind, purpose), promptOverrides),
      logline,
      premise,
    ),
    agentsFilesOverride: () => {
      const agentsFile = readProjectAgentsFile(projectRoot);
      return { agentsFiles: agentsFile === null ? [] : [agentsFile] };
    },
  };
}
