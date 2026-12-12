import { existsSync, readdirSync, realpathSync, statSync, type Dirent } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import {
  resolveAuthor,
  resolveWorkspaceKind,
  WORKSPACE_KINDS,
  type ProjectFileConfig,
  type ProjectListBook,
  type ProjectListUnreadable,
  type WorkspaceKind,
} from "@whispering233/ai-editor-shared";
import { PROJECT_FILE_NAME, readProjectFile } from "@whispering233/ai-editor-db";
import { HttpError } from "./middleware/error.js";
import { workspaceDirOf } from "./workspace-dirs.js";

let projectRoot: string | null = null;

export function setProjectRoot(root: string | null): void {
  projectRoot = root;
}

export function getProjectRoot(): string | null {
  return projectRoot;
}

export function requireProjectRoot(): string {
  if (projectRoot === null) {
    throw new HttpError(500, "INTERNAL_ERROR", "创作根未初始化（startServer 未调用 setProjectRoot）");
  }
  return projectRoot;
}

export function resolveProjectDir(rawPath: string): string {
  if (typeof rawPath !== "string" || rawPath.trim() === "") {
    throw new HttpError(400, "INVALID_PROJECT_PATH", "path 不能为空");
  }
  if (!isAbsolute(rawPath)) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", "path 必须是绝对路径");
  }
  const resolved = resolve(rawPath);
  let real: string;
  try {
    real = realpathSync(resolved);
  } catch {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `路径不存在或不可访问: ${resolved}`);
  }
  if (real !== resolved) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `路径含符号链接跳转，已拒绝: ${resolved}`);
  }
  return resolved;
}

function projectFileMtime(dir: string): string {
  try {
    return statSync(join(dir, PROJECT_FILE_NAME)).mtime.toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

export function listWorkspaceDir(
  kind: WorkspaceKind,
  root: string,
): { books: ProjectListBook[]; unreadable: ProjectListUnreadable[] } {
  const kindDir = workspaceDirOf(root, kind);
  let entries: Dirent[];
  try {
    entries = readdirSync(kindDir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { books: [], unreadable: [] };
    throw err;
  }
  const books: ProjectListBook[] = [];
  const unreadable: ProjectListUnreadable[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = join(kindDir, entry.name);
    let config: ProjectFileConfig | null;
    try {
      config = readProjectFile(dir);
    } catch (err) {
      unreadable.push({
        name: entry.name,
        path: dir,
        reason: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    if (config === null) continue;
    const bookKind = resolveWorkspaceKind(config.kind);
    books.push({
      id: config.id,
      name: entry.name,
      path: dir,
      kind: bookKind,
      authorId: bookKind === "practice" ? (resolveAuthor(config.author_id)?.id ?? null) : null,
      updatedAt: config.updated_at ?? projectFileMtime(dir),
    });
  }
  return { books, unreadable };
}

export function isBookNameValid(name: string): boolean {
  return name !== "" && !/[\\/]|^\.+$|[\u0000-\u001f]/.test(name);
}

export function findBookDirById(root: string, id: string): { dir: string; kind: WorkspaceKind } | null {
  for (const kind of WORKSPACE_KINDS) {
    const kindDir = workspaceDirOf(root, kind);
    let entries: Dirent[];
    try {
      entries = readdirSync(kindDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const dir = join(kindDir, e.name);
      const config = readProjectFile(dir);
      if (config !== null && config.id === id) return { dir, kind };
    }
  }
  return null;
}

export function uniqueBookDir(root: string, name: string, kind: WorkspaceKind): string {
  const kindDir = workspaceDirOf(root, kind);
  let candidate = join(kindDir, name);
  for (let n = 2; existsSync(candidate); n++) {
    candidate = join(kindDir, `${name} (${n})`);
  }
  return candidate;
}