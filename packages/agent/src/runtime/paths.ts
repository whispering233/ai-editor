import { join, resolve } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { AGENTS_FILE_NAME } from "@whispering233/ai-editor-shared/schemas";
import type { ContextSessionType } from "@whispering233/ai-editor-shared";

export const SESSIONS_DIR_NAME = "sessions";

export const DEDUCTION_SESSIONS_DIR_NAME = "deduction";

export const COMPLETION_SESSIONS_DIR_NAME = "completion";

export { AGENTS_FILE_NAME };

export function resolveAgentDir(override?: string): string {
  return override === undefined ? getAgentDir() : resolve(override);
}

export function projectSessionsDir(projectRoot: string): string {
  return join(resolve(projectRoot), SESSIONS_DIR_NAME);
}

const SESSIONS_SUBDIR_BY_TYPE: Record<ContextSessionType, string | null> = {
  chat: null,
  deduction: DEDUCTION_SESSIONS_DIR_NAME,
  completion: COMPLETION_SESSIONS_DIR_NAME,
};

export function sessionsDirOf(projectRoot: string, type: ContextSessionType): string {
  const sub = SESSIONS_SUBDIR_BY_TYPE[type];
  return sub === null ? projectSessionsDir(projectRoot) : join(projectSessionsDir(projectRoot), sub);
}

export function projectDeductionSessionsDir(projectRoot: string): string {
  return join(projectSessionsDir(projectRoot), DEDUCTION_SESSIONS_DIR_NAME);
}

export function projectAgentsFilePath(projectRoot: string): string {
  return join(resolve(projectRoot), AGENTS_FILE_NAME);
}
