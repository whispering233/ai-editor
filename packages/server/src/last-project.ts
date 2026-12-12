import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeJsonAtomic } from "@whispering233/ai-editor-db";
import { ROOT_CONFIG_RELATIVE_PATH } from "./root-config.js";

function configFilePath(projectRoot: string): string {
  return join(projectRoot, ROOT_CONFIG_RELATIVE_PATH);
}

export const LAST_PROJECT_KEY = "lastProject";

function readRootConfig(projectRoot: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(configFilePath(projectRoot), "utf8"));
    if (typeof parsed === "object" && parsed !== null) return parsed as Record<string, unknown>;
  } catch {
  }
  return {};
}

export function readLastProject(projectRoot: string): string | null {
  const value = readRootConfig(projectRoot)[LAST_PROJECT_KEY];
  return typeof value === "string" && value !== "" ? value : null;
}

export function writeLastProject(projectRoot: string, projectDir: string): void {
  try {
    const next = { ...readRootConfig(projectRoot), [LAST_PROJECT_KEY]: projectDir };
    mkdirSync(dirname(configFilePath(projectRoot)), { recursive: true });
    writeJsonAtomic(configFilePath(projectRoot), next);
  } catch {
  }
}

export function clearLastProject(projectRoot: string): void {
  try {
    const current = readRootConfig(projectRoot);
    if (!(LAST_PROJECT_KEY in current)) return;
    const next = { ...current };
    delete next[LAST_PROJECT_KEY];
    mkdirSync(dirname(configFilePath(projectRoot)), { recursive: true });
    writeJsonAtomic(configFilePath(projectRoot), next);
  } catch {
  }
}
