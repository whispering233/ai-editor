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

function writeRootConfig(projectRoot: string, config: Record<string, unknown>): void {
  mkdirSync(dirname(configFilePath(projectRoot)), { recursive: true });
  writeJsonAtomic(configFilePath(projectRoot), config);
}

export function writeLastProject(projectRoot: string, projectDir: string): void {
  try {
    writeRootConfig(projectRoot, { ...readRootConfig(projectRoot), [LAST_PROJECT_KEY]: projectDir });
  } catch {
    return;
  }
}

export function clearLastProject(projectRoot: string): void {
  try {
    const current = readRootConfig(projectRoot);
    if (!(LAST_PROJECT_KEY in current)) return;
    const next = { ...current };
    delete next[LAST_PROJECT_KEY];
    writeRootConfig(projectRoot, next);
  } catch {
    return;
  }
}
