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

/** system prompt 组合：**内核提示词 → 一句话主线 → 故事前提**，其余段由 pi 追加。任一为空（缺键 / 清空）
 * ⇒ 整段（含标题）不出现（空值不得留空标题，否则前缀差异看不出来）；次序固定，前缀逐字节可复现（缓存）。 */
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

/** 资源加载选项：内核提示词作 system prompt 主体 + 只注入项目根 AGENTS.md。内核提示词按「工作区类型 +
 * 会话用途」取；`promptOverrides` = 书级覆盖（缺键回落内置，**只改文本不改工具面**）；`agentsFilesOverride` 忽略 pi 发现结果。 */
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
