import { join } from "node:path";
import { statSync } from "node:fs";
import type { ProjectFileConfig } from "@whispering233/ai-editor-shared";
import { resolveWorkspaceKind } from "@whispering233/ai-editor-shared";
import { AGENTS_FILE_NAME } from "@whispering233/ai-editor-shared/schemas";
import { readTextFileOrNull, writeJsonAtomic, writeTextAtomic } from "./atomic.js";

export const PROJECT_FILE_NAME = "project.json";

export { AGENTS_FILE_NAME };

export function readProjectFile(dir: string): ProjectFileConfig | null {
  const raw = readTextFileOrNull(join(dir, PROJECT_FILE_NAME));
  if (raw === null) return null;
  return validateProjectFile(JSON.parse(raw));
}

function validateProjectFile(parsed: unknown): ProjectFileConfig {
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as Record<string, unknown>).id !== "string" ||
    typeof (parsed as Record<string, unknown>).name !== "string" ||
    typeof (parsed as Record<string, unknown>).schema_version !== "number"
  ) {
    throw new Error("project.json 顶层结构不符（需 {id:string, name:string, schema_version:number, ...}）");
  }
  const config = parsed as ProjectFileConfig;
  if (config.kind !== undefined && resolveWorkspaceKind(config.kind) !== config.kind) {
    delete config.kind;
  }
  return config;
}

export function writeProjectFile(dir: string, config: ProjectFileConfig): void {
  writeJsonAtomic(join(dir, PROJECT_FILE_NAME), config);
}

export function readAgentsFile(dir: string): string | null {
  return readTextFileOrNull(join(dir, AGENTS_FILE_NAME));
}

export function writeAgentsFile(dir: string, content: string): void {
  writeTextAtomic(join(dir, AGENTS_FILE_NAME), content);
}

export function agentsFileMtimeIso(dir: string): string | null {
  try {
    return statSync(join(dir, AGENTS_FILE_NAME)).mtime.toISOString();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
