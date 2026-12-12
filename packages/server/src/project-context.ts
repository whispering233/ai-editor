import { basename, join } from "node:path";
import { mkdirSync } from "node:fs";
import type { ProjectFileConfig } from "@whispering233/ai-editor-shared";
import { generateProjectId, DEFAULT_BACKUP_FREQUENCY_MINUTES, resolveWorkspaceKind } from "@whispering233/ai-editor-shared";
import { closeDatabase, openDatabase, setUserVersion, type Db } from "@whispering233/ai-editor-db";
import { ensureSchemaCompatible, SchemaVersionError, type MigrationResult } from "@whispering233/ai-editor-db";
import { readProjectFile, writeProjectFile } from "@whispering233/ai-editor-db";
import { writeOutlineFile } from "@whispering233/ai-editor-db";
import { SCHEMA_VERSION } from "@whispering233/ai-editor-db";
import { nowIso } from "@whispering233/ai-editor-db";
import { DATA_DB_FILE_NAME } from "@whispering233/ai-editor-db";
import { HttpError, type ApiErrorCode } from "./middleware/error.js";
import { ensureParseableBackup, setProjectTick, startAutoBackup, stopAutoBackup } from "./backup.js";
import { maybeAutoPush } from "./cloud/auto-push.js";
import { disposeProjectRuntime } from "./chat-runtime.js";

export interface ProjectContext {
  root: string;
  config: ProjectFileConfig;
  db: Db;
}

let currentProject: ProjectContext | null = null;

setProjectTick({
  onTick: (project) => void maybeAutoPush(project),
});

export function setCurrentProject(project: ProjectContext | null): void {
  disposeProjectRuntime();
  currentProject = project;
  if (project !== null) {
    ensureParseableBackup(project);
    startAutoBackup(project);
  } else {
    stopAutoBackup();
  }
}

export function getCurrentProject(): ProjectContext | null {
  return currentProject;
}

export function requireCurrentProject(): ProjectContext {
  if (currentProject === null) {
    throw new HttpError(409, "NO_PROJECT_OPEN" as ApiErrorCode, "当前无已打开的项目，请先 POST /api/v1/project/open");
  }
  return currentProject;
}

export function rethrowGuardingDanglingProject(err: unknown): never {
  const current = currentProject;
  if (current !== null && !current.db.open) setCurrentProject(null);
  throw err;
}

export function openProjectDatabase(dir: string): { db: Db; result: MigrationResult } {
  const dbPath = join(dir, DATA_DB_FILE_NAME);
  const db = openDatabase(dbPath);
  try {
    const out = ensureSchemaCompatible(db, dir, dbPath);
    return { db: out.db, result: out.result };
  } catch (err) {
    closeDatabase(db);
    throw err;
  }
}

export function detectProject(root: string): ProjectContext | null {
  const existing = readProjectFile(root);
  if (existing === null) {
    return null;
  }
  let db: Db;
  try {
    ({ db } = openProjectDatabase(root));
  } catch (err) {
    logStartupOpenFailure(root, err);
    return null;
  }
  const project: ProjectContext = { root, config: existing, db };
  return project;
}

function logStartupOpenFailure(root: string, err: unknown): void {
  if (err instanceof SchemaVersionError) {
    console.error(`[server] 启动自动打开被拒绝（data.db 版本高于程序版本，已回待命）: ${root} — ${err.message}`);
    return;
  }
  console.error(`[server] 启动自动打开失败（已回待命，下次 open/重启重试）: ${root}`, err);
}

export function initProject(
  root: string,
  configOverride?: Partial<Pick<ProjectFileConfig, "name" | "language" | "kind" | "author_id">>,
): ProjectContext {
  mkdirSync(root, { recursive: true });
  const now = nowIso();
  const config: ProjectFileConfig = {
    id: generateProjectId(),
    name: basename(root),
    language: "zh",
    schema_version: SCHEMA_VERSION,
    current_position: null,
    backup_frequency_minutes: DEFAULT_BACKUP_FREQUENCY_MINUTES,
    created_at: now,
    updated_at: now,
    ...configOverride,
    kind: resolveWorkspaceKind(configOverride?.kind),
  };
  writeProjectFile(root, config);
  writeOutlineFile(root, { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });
  const db = openDatabase(join(root, DATA_DB_FILE_NAME));
  setUserVersion(db, SCHEMA_VERSION);
  return { root, config, db };
}

export function closeProject(project: ProjectContext): void {
  closeDatabase(project.db);
}
