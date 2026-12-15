import { createHash } from "node:crypto";
import { readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import type { ProjectFileConfig } from "@whispering233/ai-editor-shared";
import {
  DATA_DB_FILE_NAME,
  OUTLINE_FILE_NAME,
  PROJECT_FILE_NAME,
  SCHEMA_VERSION,
  upsertDocument,
} from "@whispering233/ai-editor-db";
import { getCurrentProject } from "../project-context.js";

export const T1 = "2026-11-01T10:00:00Z";

export function makeConfig(id: string, name: string): ProjectFileConfig {
  return {
    id,
    name,
    language: "zh",
    schema_version: SCHEMA_VERSION,
    current_position: null,
    created_at: "2026-08-01T10:00:00Z",
    updated_at: "2026-08-01T10:00:00Z",
  };
}

export function trySymlink(target: string, path: string): boolean {
  try {
    symlinkSync(target, path);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES") return false;
    throw err;
  }
}

export function threeFileSha256(dir: string): Record<string, string> {
  const digest = (file: string): string => createHash("sha256").update(readFileSync(join(dir, file))).digest("hex");
  return {
    [PROJECT_FILE_NAME]: digest(PROJECT_FILE_NAME),
    [OUTLINE_FILE_NAME]: digest(OUTLINE_FILE_NAME),
    [DATA_DB_FILE_NAME]: digest(DATA_DB_FILE_NAME),
  };
}

export function writeChapterText(chapterId: string, text: string): void {
  upsertDocument(getCurrentProject()!.db, {
    ownerKind: "chapter",
    ownerId: chapterId,
    content: JSON.stringify([{ id: "b1", type: "paragraph", content: text }]),
    contentText: text,
    now: T1,
  });
}
