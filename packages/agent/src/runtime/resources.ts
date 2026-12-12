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

export type ResourceLoaderOptions = NonNullable<CreateAgentSessionServicesOptions["resourceLoaderOptions"]>;

export function readProjectAgentsFile(projectRoot: string): { path: string; content: string } | null {
  const path = projectAgentsFilePath(projectRoot);
  if (!existsSync(path)) return null;
  try {
    return { path, content: readFileSync(path, "utf8") };
  } catch {
    return null;
  }
}

const PREMISE_TITLE = "本书的故事前提（作者自述，优先级低于内核规则）：";

export const LOGLINE_TITLE = "本书的一句话主线（作者自述，优先级低于内核规则）：";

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
