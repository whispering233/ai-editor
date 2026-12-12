import { existsSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import {
  MAX_CLOUD_BACKUPS,
  parseBackupFileName,
  toBackupEntry,
  type CloudBackupEntry,
  type CloudLocalState,
  type CloudPullResult,
  type CloudPushResult,
  type CloudSyncState,
} from "@whispering233/ai-editor-shared";
import { HttpError } from "../middleware/error.js";
import type { ProjectContext } from "../project-context.js";
import { BACKUPS_DIR_NAME, hasFileChangesSince, hasUnbackedChanges, restoreBackup, writeRawBackupFile } from "../backup.js";
import { readBookState, readWebdavConfig, requireWebdav, writeBookState } from "./state.js";
import { createWebdavClient, type DavEntry, type WebdavClient } from "./webdav.js";

export const MAX_CLOUD_FILE_BYTES = 500 * 1024 * 1024;

export const CLOUD_TMP_PREFIX = ".tmp-";

export type PushResult = CloudPushResult;

export interface PushOptions {
  fileName?: string;
  force?: boolean;
}

function latestLocalBackupName(backupsDir: string): string | null {
  let files: string[];
  try {
    files = readdirSync(backupsDir);
  } catch {
    return null;
  }
  let latest: { name: string; time: number } | null = null;
  for (const file of files) {
    const parsed = parseBackupFileName(file);
    if (parsed === null) continue;
    const time = parsed.time.getTime();
    if (latest === null || time > latest.time) latest = { name: file, time };
  }
  return latest?.name ?? null;
}

function resolveLocalBackup(
  project: ProjectContext,
  fileName?: string,
): { fileName: string; bytes: Uint8Array; size: number } {
  const backupsDir = join(project.root, BACKUPS_DIR_NAME);
  const name = fileName ?? latestLocalBackupName(backupsDir);
  if (name === null) {
    throw new HttpError(404, "VALIDATION_ERROR", "本机没有可推送的备份（先「立即备份」生成一份）");
  }
  if (parseBackupFileName(name) === null) {
    throw new HttpError(400, "VALIDATION_ERROR", `备份文件名不在白名单内: ${name}`);
  }
  const path = join(backupsDir, name);
  if (!existsSync(path)) {
    throw new HttpError(404, "VALIDATION_ERROR", `备份不存在: ${name}`);
  }
  const bytes = readFileSync(path);
  return { fileName: name, bytes, size: bytes.length };
}

export function toCloudBackups(entries: readonly DavEntry[]): CloudBackupEntry[] {
  const out: CloudBackupEntry[] = [];
  for (const entry of entries) {
    if (entry.isCollection) continue;
    const parsed = parseBackupFileName(entry.name);
    if (parsed === null) continue;
    out.push(toBackupEntry(entry.name, parsed, entry.size ?? 0));
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function findExistingCloudDir(
  client: WebdavClient,
  project: ProjectContext,
  cachedDirName?: string,
): Promise<string | null> {
  const id = project.config.id;
  if (typeof cachedDirName === "string" && cachedDirName !== "" && (await client.list(cachedDirName)) !== null) {
    return cachedDirName;
  }
  const root = await client.list("");
  const match = (root ?? []).find(
    (entry) => entry.isCollection && (entry.name === id || entry.name.endsWith(`-${id}`)),
  );
  return match?.name ?? null;
}

export async function ensureBookDir(
  client: WebdavClient,
  dirName: string,
  project: ProjectContext,
): Promise<string> {
  const candidates = [dirName, `ai-editor-${project.config.id}`, project.config.id].filter(
    (name, i, all) => all.indexOf(name) === i,
  );
  let lastErr: unknown;
  for (const name of candidates) {
    try {
      await client.mkcol(name);
      if (name !== dirName) {
        console.warn(`[cloud] 云盘拒绝较长的目录名，改用「${name}」（原候选「${dirName}」）`);
      }
      return name;
    } catch (err) {
      lastErr = err;
      const upstream = err instanceof HttpError ? err.upstreamStatus : undefined;
      if (upstream === undefined || upstream < 400 || upstream >= 500) throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("云盘拒绝创建书目录（名字长度限制？）");
}

export async function resolveBookDirName(
  client: WebdavClient,
  project: ProjectContext,
  cachedDirName?: string,
): Promise<string> {
  return (
    (await findExistingCloudDir(client, project, cachedDirName)) ?? `${project.config.name}-${project.config.id}`
  );
}

function headOf(backups: readonly CloudBackupEntry[]): CloudBackupEntry | null {
  return backups.length === 0 ? null : (backups[0] as CloudBackupEntry);
}

export async function cleanCloudTempFiles(client: WebdavClient, dirName: string, entries: readonly DavEntry[]): Promise<void> {
  for (const entry of entries) {
    if (entry.isCollection || !entry.name.startsWith(CLOUD_TMP_PREFIX)) continue;
    try {
      await client.remove(`${dirName}/${entry.name}`);
    } catch (err) {
      console.error(`[cloud] 清理云端临时文件失败（跳过）: ${entry.name}`, err);
    }
  }
}

export async function pruneCloudBackups(
  client: WebdavClient,
  dirName: string,
  entries: readonly DavEntry[],
): Promise<string[]> {
  const deletable = entries
    .filter((entry) => !entry.isCollection)
    .map((entry) => ({ entry, parsed: parseBackupFileName(entry.name) }))
    .filter((x): x is { entry: DavEntry; parsed: NonNullable<ReturnType<typeof parseBackupFileName>> } => x.parsed !== null)
    .filter((x) => x.parsed.name === undefined)
    .sort((a, b) => b.parsed.time.getTime() - a.parsed.time.getTime());
  const pruned: string[] = [];
  for (const { entry } of deletable.slice(MAX_CLOUD_BACKUPS)) {
    try {
      await client.remove(`${dirName}/${entry.name}`);
      pruned.push(entry.name);
    } catch (err) {
      console.error(`[cloud] 清理云端旧备份失败（不阻塞推送）: ${entry.name}`, err);
    }
  }
  return pruned;
}

function archiveCloudHead(project: ProjectContext, fileName: string, bytes: Uint8Array): { fileName: string } {
  writeRawBackupFile(project.root, fileName, bytes);
  return { fileName };
}

export async function renameCloudDir(project: ProjectContext): Promise<void> {
  const webdav = readWebdavConfig();
  if (webdav === null) return;
  const client = createWebdavClient(webdav);
  const state = readBookState(project.config.id);
  const current = await findExistingCloudDir(client, project, state?.dirName);
  if (current === null) return;
  const next = `${project.config.name}-${project.config.id}`;
  if (current === next) return;
  await client.move(current, next);
  writeBookState(project.config.id, { dirName: next });
}

export function cloudFileSet(entries: readonly DavEntry[]): string[] {
  return entries
    .filter((entry) => !entry.isCollection && parseBackupFileName(entry.name) !== null)
    .map((entry) => entry.name)
    .sort();
}

export interface CloudSyncComputation {
  local: CloudLocalState | null;
  state: CloudSyncState;
}

export function computeCloudSync(
  project: ProjectContext | null,
  webdavConfigured: boolean,
  remote: { files: readonly string[] } | null,
): CloudSyncComputation {
  if (project === null) {
    return { local: null, state: webdavConfigured ? "no-project" : "unconfigured" };
  }
  const state = readBookState(project.config.id);
  const lastSyncAt = state?.lastSyncAt ?? null;
  const dirty = lastSyncAt === null ? true : hasFileChangesSince(project, new Date(lastSyncAt));
  const local: CloudLocalState = {
    lastPushedFileName: state?.lastPushedFileName ?? null,
    lastSyncAt,
    dirty,
    latestBackupFileName: latestLocalBackupName(join(project.root, BACKUPS_DIR_NAME)),
    backupStale: hasUnbackedChanges(project) && dirty,
    ...(state?.lastAutoPushError !== undefined ? { lastAutoPushError: state.lastAutoPushError } : {}),
  };
  if (!webdavConfigured) return { local, state: "unconfigured" };
  if (remote === null) return { local, state: "unreachable" };
  const seen = state?.lastSeenCloudFiles;
  const remoteChanged =
    seen === undefined ? remote.files.length > 0 : seen.join("\n") !== [...remote.files].sort().join("\n");
  if (remoteChanged && dirty) return { local, state: "conflict" };
  if (remoteChanged) return { local, state: "remote-ahead" };
  if (dirty) return { local, state: "local-ahead" };
  return { local, state: "synced" };
}

export interface PullOptions {
  fileName?: string;
}

export async function pullBackup(project: ProjectContext, options: PullOptions = {}): Promise<CloudPullResult> {
  const webdav = requireWebdav();
  if (options.fileName !== undefined && parseBackupFileName(options.fileName) === null) {
    throw new HttpError(400, "VALIDATION_ERROR", `备份文件名不在白名单内: ${options.fileName}`);
  }
  const projectId = project.config.id;
  const client = createWebdavClient(webdav);
  const stateBefore = readBookState(projectId);
  const dirName = await findExistingCloudDir(client, project, stateBefore?.dirName);
  const entries = dirName === null ? [] : ((await client.list(dirName)) ?? []);
  const backups = toCloudBackups(entries);
  const head = backups[0] ?? null;
  const target =
    options.fileName === undefined ? head : (backups.find((entry) => entry.fileName === options.fileName) ?? null);
  if (target === null || dirName === null) {
    throw new HttpError(
      404,
      "CLOUD_FILE_NOT_FOUND",
      options.fileName === undefined
        ? "云端还没有可拉取的备份（先在本机推送一份）"
        : `云端那份备份已不存在: ${options.fileName}（可能已被保留策略清理或手动删除）`,
    );
  }

  const bytes = await client.get(`${dirName}/${target.fileName}`);
  if (bytes === null) {
    throw new HttpError(404, "CLOUD_FILE_NOT_FOUND", `云端那份备份已不存在: ${target.fileName}`);
  }

  const backupsDir = join(project.root, BACKUPS_DIR_NAME);
  const localPath = join(backupsDir, target.fileName);
  const createdLocally = !existsSync(localPath);
  if (createdLocally) writeRawBackupFile(project.root, target.fileName, bytes);

  let restored: ReturnType<typeof restoreBackup>;
  try {
    restored = restoreBackup(project, target.fileName);
  } catch (err) {
    if (createdLocally) {
      try {
        unlinkSync(localPath);
      } catch {
      }
    }
    throw err;
  }

  writeBookState(projectId, {
    dirName,
    lastPushedFileName: target.fileName,
    lastSeenHeadFileName: head.fileName,
    lastSyncAt: new Date().toISOString(),
    lastSeenCloudFiles: cloudFileSet(entries),
  });

  return {
    pulled: target,
    snapshot: restored.snapshot,
  };
}

export async function pushBackup(project: ProjectContext, options: PushOptions = {}): Promise<PushResult> {
  const webdav = requireWebdav();
  const local = resolveLocalBackup(project, options.fileName);
  const projectId = project.config.id;
  const client = createWebdavClient(webdav);

  const stateBefore = readBookState(projectId);
  const resolved = await resolveBookDirName(client, project, stateBefore?.dirName);
  let dirName = resolved;
  let entries = await client.list(dirName);
  if (entries === null) {
    if ((await client.list("")) === null) await client.ensureWorkingRoot();
    dirName = await ensureBookDir(client, dirName, project);
    entries = (await client.list(dirName)) ?? [];
  }

  await cleanCloudTempFiles(client, dirName, entries);
  entries = (await client.list(dirName)) ?? [];
  const backups = toCloudBackups(entries);
  const head = headOf(backups);
  const lastPushed = stateBefore?.lastPushedFileName;
  const conflicted = head !== null && head.fileName !== lastPushed;

  let snapshot: { fileName: string } | undefined;
  if (conflicted && options.force === true) {
    const bytes = await client.get(`${dirName}/${head.fileName}`);
    if (bytes !== null) snapshot = archiveCloudHead(project, head.fileName, bytes);
  } else if (conflicted) {
    throw new HttpError(
      409,
      "CLOUD_CONFLICT",
      `云端已有更新的备份（${head.fileName}），本机上次推送的是 ${lastPushed ?? "（无记录）"}——请先拉取查看，或选择用本机覆盖云端`,
    );
  }

  if (local.size > MAX_CLOUD_FILE_BYTES) {
    throw new HttpError(
      400,
      "CLOUD_BACKUP_TOO_LARGE",
      `备份包 ${(local.size / 1024 / 1024).toFixed(1)}MB 超过云盘单文件上限 ${MAX_CLOUD_FILE_BYTES / 1024 / 1024}MB，未推送`,
    );
  }

  const alreadyThere = entries.some((entry) => !entry.isCollection && entry.name === local.fileName && entry.size === local.size);
  if (!alreadyThere) {
    const tmpName = `${CLOUD_TMP_PREFIX}${local.fileName}`;
    await client.put(`${dirName}/${tmpName}`, local.bytes);
    try {
      await client.move(`${dirName}/${tmpName}`, `${dirName}/${local.fileName}`);
    } catch (err) {
      try {
        await client.remove(`${dirName}/${tmpName}`);
      } catch {
      }
      throw err;
    }
  }

  const pruned = await pruneCloudBackups(client, dirName, await client.list(dirName).then((list) => list ?? []));
  const after = (await client.list(dirName)) ?? [];

  writeBookState(projectId, {
    dirName,
    lastPushedFileName: local.fileName,
    lastSeenHeadFileName: toCloudBackups(after)[0]?.fileName ?? local.fileName,
    lastSyncAt: new Date().toISOString(),
    lastSeenCloudFiles: cloudFileSet(after),
    lastAutoPushError: undefined,
  });

  const parsedLocal = parseBackupFileName(local.fileName) as NonNullable<ReturnType<typeof parseBackupFileName>>;
  const pushed: CloudBackupEntry = toBackupEntry(local.fileName, parsedLocal, local.size);
  return {
    pushed,
    remote: { dirName, headFileName: local.fileName },
    pruned,
    ...(snapshot !== undefined ? { snapshot } : {}),
  };
}
