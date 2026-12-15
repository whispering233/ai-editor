import { closeSync, existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Unzip, UnzipInflate, zipSync } from "fflate";
import { BACKUP_FREQUENCIES, DEFAULT_BACKUP_FREQUENCY_MINUTES, formatBackupFileName, MAX_BACKUPS_PER_PROJECT, MAX_BACKUP_NAME_LENGTH, parseBackupFileName, resolveWorkspaceKind, sanitizeBackupName, toBackupEntry, WORKSPACE_KIND_LABELS, type BackupEntry, type BackupKind, type BackupStats, type WorkspaceKind } from "@whispering233/ai-editor-shared";
import { PROJECT_EXPORT_FILE_NAMES, PROJECT_EXPORT_OPTIONAL_FILE_NAMES } from "@whispering233/ai-editor-shared/schemas";
import {
  closeDatabase,
  checkpointWal,
  DATA_DB_FILE_NAME,
  ensureSchemaCompatible,
  getBackupStats,
  getUserVersion,
  hasMigrationPath,
  openDatabase,
  OUTLINE_FILE_NAME,
  PROJECT_FILE_NAME,
  readProjectFile,
  SCHEMA_VERSION,
} from "@whispering233/ai-editor-db";
import { SESSIONS_DIR_NAME } from "@whispering233/ai-editor-agent";
import { currentDeviceName } from "./cloud/device.js";
import { equalsCredential, readWebdavConfig } from "./cloud/state.js";
import { HttpError } from "./middleware/error.js";
import type { ProjectContext } from "./project-context.js";

export const BACKUPS_DIR_NAME = ".backups";

export const LEGACY_PACKED_DIR_NAMES: readonly string[] = [SESSIONS_DIR_NAME];

export function isAllowedBackupEntry(name: string): boolean {
  if ((PROJECT_EXPORT_FILE_NAMES as readonly string[]).includes(name)) return true;
  if ((PROJECT_EXPORT_OPTIONAL_FILE_NAMES as readonly string[]).includes(name)) return true;
  return LEGACY_PACKED_DIR_NAMES.some((d) => name.startsWith(`${d}/`)) && !name.split("/").includes("..");
}

function assertNotCredential(label: string): void {
  if (!equalsCredential(label, readWebdavConfig()?.password)) return;
  throw new HttpError(
    400,
    "VALIDATION_ERROR",
    "备份名称不能与 WebDAV 应用密码相同（它会写进备份文件名并上传到云盘）",
  );
}

export const MAX_UNZIP_BUDGET = 200 * 1024 * 1024;

const BACKUP_CHANGE_TOLERANCE_MS = 1000;

function assertBackupFileNameFormat(fileName: string): NonNullable<ReturnType<typeof parseBackupFileName>> {
  const parsed = parseBackupFileName(fileName);
  if (parsed === null) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `备份文件名格式非法（仅接受 <YYYYMMDD-HHmmssSSS>-<自动|手动>-<设备>[-<标签>][-人物N-设定N-章N].zip：小说含尾部统计段、练习区到标签为止）: ${fileName}`,
    );
  }
  return parsed;
}

export function createBackupZip(project: ProjectContext): Uint8Array<ArrayBuffer> {
  const dir = project.root;
  checkpointWal(project.db);
  const zipEntries: Record<string, Uint8Array> = {
    [PROJECT_FILE_NAME]: readFileSync(join(dir, PROJECT_FILE_NAME)),
    [OUTLINE_FILE_NAME]: readFileSync(join(dir, OUTLINE_FILE_NAME)),
    [DATA_DB_FILE_NAME]: readFileSync(join(dir, DATA_DB_FILE_NAME)),
  };
  for (const name of PROJECT_EXPORT_OPTIONAL_FILE_NAMES) {
    try {
      zipEntries[name] = readFileSync(join(dir, name));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }
  return zipSync(zipEntries, { level: 6 });
}

function uniqueBackupFileName(
  backupsDir: string,
  date: Date,
  opts: { kind?: BackupKind; name?: string; device: string; stats?: BackupStats },
): { fileName: string; date: Date } {
  const { kind = "auto", name, device, stats } = opts;
  let fileName = formatBackupFileName(date, { kind, name, device, stats });
  while (existsSync(join(backupsDir, fileName))) {
    date = new Date(date.getTime() + 1);
    fileName = formatBackupFileName(date, { kind, name, device, stats });
  }
  return { fileName, date };
}

export function writeBackup(project: ProjectContext, opts?: { name?: string; kind?: BackupKind }): BackupEntry {
  const kind = opts?.kind ?? "auto";
  let name: string | undefined;
  if (opts?.name !== undefined) {
    const sanitized = sanitizeBackupName(opts.name);
    if (sanitized === null) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        `备份名称非法（trim 后 1-${MAX_BACKUP_NAME_LENGTH} 字符，禁路径分隔符/保留字符/控制字符/纯点）`,
      );
    }
    assertNotCredential(sanitized);
    name = sanitized;
  }
  const stats = resolveWorkspaceKind(project.config.kind) === "novel" ? getBackupStats(project.db, project.root) : undefined;
  const device = currentDeviceName();
  const zip = createBackupZip(project);
  const backupsDir = join(project.root, BACKUPS_DIR_NAME);
  mkdirSync(backupsDir, { recursive: true });
  const { fileName, date } = uniqueBackupFileName(backupsDir, new Date(), { kind, name, device, stats });
  writeRawBackupFile(project.root, fileName, zip);
  pruneBackups(backupsDir);
  return toBackupEntry(fileName, { time: date, kind, name, device, stats }, zip.length);
}

export function writeRawBackupFile(projectDir: string, fileName: string, bytes: Uint8Array): void {
  assertBackupFileNameFormat(fileName);
  const backupsDir = join(projectDir, BACKUPS_DIR_NAME);
  mkdirSync(backupsDir, { recursive: true });
  const path = join(backupsDir, fileName);
  if (!existsSync(path)) writeFileAtomic(path, bytes);
}

export function ensureParseableBackup(project: ProjectContext): boolean {
  try {
    let files: string[];
    try {
      files = readdirSync(join(project.root, BACKUPS_DIR_NAME), { withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => e.name);
    } catch {
      return false;
    }
    if (files.length === 0) return false;
    if (files.some((f) => parseBackupFileName(f) !== null)) return false;
    writeBackup(project, { kind: "auto" });
    return true;
  } catch (err) {
    console.error("[backup] 命名迁移兜底备份失败:", err);
    return false;
  }
}

export function renameBackup(project: ProjectContext, fileName: string, name?: string): BackupEntry {
  const parsed = assertBackupFileNameFormat(fileName);
  const backupsDir = join(project.root, BACKUPS_DIR_NAME);
  if (!existsSync(join(backupsDir, fileName))) {
    throw new HttpError(404, "VALIDATION_ERROR", `备份不存在: ${fileName}`);
  }

  let nextName: string | undefined;
  if (name !== undefined) {
    const sanitized = sanitizeBackupName(name);
    if (sanitized === null && name.trim() !== "") {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        `备份名称非法（trim 后 1-${MAX_BACKUP_NAME_LENGTH} 字符，禁路径分隔符/保留字符/控制字符/纯点）`,
      );
    }
    if (sanitized !== null) {
      assertNotCredential(sanitized);
      nextName = sanitized;
    }
  }

  const nextStats = resolveWorkspaceKind(project.config.kind) === "novel" ? parsed.stats : undefined;
  const newFileName = formatBackupFileName(parsed.time, {
    kind: parsed.kind,
    name: nextName,
    device: parsed.device,
    stats: nextStats,
  });

  if (newFileName === fileName) {
    try {
      return toBackupEntry(fileName, parsed, statSync(join(backupsDir, fileName)).size, {
        name: nextName,
        stats: nextStats,
      });
    } catch {
      throw new HttpError(404, "VALIDATION_ERROR", `备份不存在: ${fileName}`);
    }
  }

  if (existsSync(join(backupsDir, newFileName))) {
    throw new HttpError(409, "BACKUP_TARGET_EXISTS", `目标备份文件名已存在: ${newFileName}`);
  }

  renameSync(join(backupsDir, fileName), join(backupsDir, newFileName));

  let size: number;
  try {
    size = statSync(join(backupsDir, newFileName)).size;
  } catch {
    throw new HttpError(404, "VALIDATION_ERROR", `备份不存在: ${fileName}`);
  }
  return toBackupEntry(newFileName, parsed, size, { name: nextName, stats: nextStats });
}

export interface ParsedBackupFile {
  fileName: string;
  parsed: NonNullable<ReturnType<typeof parseBackupFileName>>;
}

export function collectParsedBackups(backupsDir: string): ParsedBackupFile[] {
  let files: string[];
  try {
    files = readdirSync(backupsDir);
  } catch {
    return [];
  }
  const out: ParsedBackupFile[] = [];
  for (const fileName of files) {
    const parsed = parseBackupFileName(fileName);
    if (parsed !== null) out.push({ fileName, parsed });
  }
  return out;
}

export function pruneBackups(backupsDir: string): void {
  const parsed = collectParsedBackups(backupsDir)
    .map(({ fileName, parsed }) => ({ fileName, time: parsed.time }))
    .sort((a, b) => b.time.getTime() - a.time.getTime());
  for (const extra of parsed.slice(MAX_BACKUPS_PER_PROJECT)) {
    try {
      unlinkSync(join(backupsDir, extra.fileName));
    } catch (err) {
      console.error(`[backup] 清理旧备份失败（跳过，不阻塞）: ${extra.fileName}`, err);
    }
  }
}

export function listBackups(project: ProjectContext): BackupEntry[] {
  const backupsDir = join(project.root, BACKUPS_DIR_NAME);
  return collectParsedBackups(backupsDir)
    .map(({ fileName, parsed }) => {
      try {
        return toBackupEntry(fileName, parsed, statSync(join(backupsDir, fileName)).size);
      } catch {
        return null;
      }
    })
    .filter((x): x is BackupEntry => x !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function concatChunks(chunks: Uint8Array[], totalSize: number): Uint8Array {
  const out = new Uint8Array(totalSize);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function unzipWithBudget(zipData: Uint8Array, budget: number): { entries: Record<string, Uint8Array>; names: string[] } {
  const entries: Record<string, Uint8Array> = {};
  const names: string[] = [];
  let total = 0;
  const unzipper = new Unzip((file) => {
    names.push(file.name);
    if (!isAllowedBackupEntry(file.name)) return;
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (err, chunk, final) => {
      if (err) throw err;
      size += chunk.length;
      total += chunk.length;
      if (total > budget) {
        throw new HttpError(400, "VALIDATION_ERROR", `备份包解压超出预算（${budget} 字节上限，zip 炸弹防御）`);
      }
      chunks.push(chunk);
      if (final) entries[file.name] = concatChunks(chunks, size);
    };
    file.start();
  });
  unzipper.register(UnzipInflate);
  unzipper.push(zipData, true);
  if (names.length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "不是有效的项目备份包（zip 解析失败）");
  }
  return { entries, names };
}

function isValidProjectFile(
  parsed: unknown,
): parsed is { id: string; name: string; schema_version: number; kind?: unknown } {
  if (typeof parsed !== "object" || parsed === null) return false;
  const p = parsed as Record<string, unknown>;
  return typeof p.id === "string" && p.id.length > 0 && typeof p.name === "string" && typeof p.schema_version === "number";
}

function isValidOutlineFile(parsed: unknown): boolean {
  if (typeof parsed !== "object" || parsed === null) return false;
  const p = parsed as Record<string, unknown>;
  return p.id === "root" && p.type === "root" && typeof p.schema_version === "number" && Array.isArray(p.children);
}

export function validateBackupPackage(zipData: Uint8Array): {
  entries: Record<string, Uint8Array>;
  projectId: string;
  projectName: string;
  kind: WorkspaceKind;
} {
  let entries: Record<string, Uint8Array>;
  let entryNames: string[];
  try {
    const result = unzipWithBudget(zipData, MAX_UNZIP_BUDGET);
    entries = result.entries;
    entryNames = result.names;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "VALIDATION_ERROR", "不是有效的项目备份包（zip 解析失败）");
  }
  const unknown = entryNames.filter((k) => !isAllowedBackupEntry(k));
  if (unknown.length > 0) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `备份包含未知条目: ${unknown.join(", ")}（只接受 ${[...PROJECT_EXPORT_FILE_NAMES, ...PROJECT_EXPORT_OPTIONAL_FILE_NAMES].join("/")}；存量旧包另可含 ${LEGACY_PACKED_DIR_NAMES.map((d) => `${d}/`).join("/")}，其内容被忽略）`,
    );
  }
  const missing = PROJECT_EXPORT_FILE_NAMES.filter((f) => !(f in entries));
  if (missing.length > 0) {
    throw new HttpError(400, "VALIDATION_ERROR", `备份包缺少文件: ${missing.join(", ")}（非完整项目备份）`);
  }

  const tmpDir = mkdtempSync(join(tmpdir(), "ai-editor-restore-"));
  try {
    for (const f of PROJECT_EXPORT_FILE_NAMES) {
      writeFileSync(join(tmpDir, f), entries[f]);
    }

    let projectConfig: unknown;
    try {
      projectConfig = JSON.parse(readFileSync(join(tmpDir, PROJECT_FILE_NAME), "utf8"));
    } catch {
      throw new HttpError(400, "VALIDATION_ERROR", "备份包内 project.json 不是合法 JSON");
    }
    if (!isValidProjectFile(projectConfig)) {
      throw new HttpError(400, "VALIDATION_ERROR", "备份包内 project.json 顶层不符（需 id/name/schema_version）");
    }

    try {
      const outline = JSON.parse(readFileSync(join(tmpDir, OUTLINE_FILE_NAME), "utf8"));
      if (!isValidOutlineFile(outline)) {
        throw new HttpError(400, "VALIDATION_ERROR", "备份包内 outline.json 顶层不符（需 {id:root,type:root,schema_version,children[]}）");
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, "VALIDATION_ERROR", "备份包内 outline.json 不是合法 JSON");
    }

    const dbPath = join(tmpDir, DATA_DB_FILE_NAME);
    if (statSync(dbPath).size === 0) {
      throw new HttpError(400, "VALIDATION_ERROR", "备份包内 data.db 为空文件（损坏包）");
    }
    let db: ReturnType<typeof openDatabase> | null = null;
    try {
      db = openDatabase(dbPath);
      const v = getUserVersion(db);
      const acceptable = v === SCHEMA_VERSION || (v < SCHEMA_VERSION && hasMigrationPath(v, SCHEMA_VERSION));
      if (!acceptable) {
        const hint = v > SCHEMA_VERSION ? "备份来自更高版本程序" : "备份来自旧版本程序且无可用迁移路径";
        throw new HttpError(
          409,
          "SCHEMA_VERSION_MISMATCH",
          `备份包 data.db 版本 (${v}) ${hint}（当前程序 ${SCHEMA_VERSION}），暂不支持导入或恢复`,
        );
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, "VALIDATION_ERROR", "备份包内 data.db 不是有效的 SQLite 数据库");
    } finally {
      if (db !== null) closeDatabase(db);
    }

    return {
      entries,
      projectId: projectConfig.id,
      projectName: projectConfig.name,
      kind: resolveWorkspaceKind(projectConfig.kind),
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function assertBackupKindMatches(packageKind: WorkspaceKind, targetKind: WorkspaceKind): void {
  if (packageKind === targetKind) return;
  throw new HttpError(
    400,
    "KIND_MISMATCH",
    `备份包的工作区类型（${WORKSPACE_KIND_LABELS[packageKind]}）与当前工作区（${WORKSPACE_KIND_LABELS[targetKind]}）不符`,
  );
}

function resolveBackupFrequency(value: number | null | undefined): number | null {
  if (value === undefined) return DEFAULT_BACKUP_FREQUENCY_MINUTES;
  if (value === null || value === 0) return null;
  return (BACKUP_FREQUENCIES as readonly number[]).includes(value) ? value : null;
}

function latestBackupTime(backupsDir: string): Date | null {
  let latest: Date | null = null;
  for (const { parsed } of collectParsedBackups(backupsDir)) {
    if (latest === null || parsed.time.getTime() > latest.getTime()) latest = parsed.time;
  }
  return latest;
}

export function hasFileChangesSince(project: ProjectContext, since: Date): boolean {
  return hasChangesSince(project, since, { extraFiles: PROJECT_EXPORT_OPTIONAL_FILE_NAMES });
}

function hasChangesSince(
  project: ProjectContext,
  since: Date,
  scope: { extraFiles?: readonly string[] },
): boolean {
  const strictLimit = since.getTime();
  const tolerantLimit = strictLimit + BACKUP_CHANGE_TOLERANCE_MS;
  for (const name of [PROJECT_FILE_NAME, OUTLINE_FILE_NAME]) {
    try {
      if (statSync(join(project.root, name)).mtimeMs > strictLimit) return true;
    } catch {
      return true;
    }
  }
  try {
    if (statSync(join(project.root, DATA_DB_FILE_NAME)).mtimeMs > tolerantLimit) return true;
  } catch {
    return true;
  }
  const walPath = join(project.root, `${DATA_DB_FILE_NAME}-wal`);
  try {
    if (statSync(walPath).mtimeMs > tolerantLimit) return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") return true;
  }
  for (const name of scope.extraFiles ?? []) {
    try {
      if (statSync(join(project.root, name)).mtimeMs > strictLimit) return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") return true;
    }
  }
  return false;
}

export function latestParseableBackupTime(project: ProjectContext): Date | null {
  return latestBackupTime(join(project.root, BACKUPS_DIR_NAME));
}

export function hasUnbackedChanges(project: ProjectContext): boolean {
  const latest = latestParseableBackupTime(project);
  if (latest === null) return true;
  return hasFileChangesSince(project, latest);
}

export function maybeAutoBackup(project: ProjectContext): boolean {
  if (resolveBackupFrequency(project.config.backup_frequency_minutes) === null) return false;
  const backupsDir = join(project.root, BACKUPS_DIR_NAME);
  const lastBackupAt = latestBackupTime(backupsDir);
  if (lastBackupAt !== null && !hasFileChangesSince(project, lastBackupAt)) return false;
  writeBackup(project);
  return true;
}

let backupTimer: ReturnType<typeof setTimeout> | null = null;

export interface ProjectTickHooks {
  onTick?: (project: ProjectContext) => void;
}

let tickHooks: ProjectTickHooks = {};

export function setProjectTick(hooks: ProjectTickHooks): void {
  tickHooks = hooks;
}

export function startAutoBackup(project: ProjectContext): void {
  stopAutoBackup();
  scheduleNext(project);
}

export function stopAutoBackup(): void {
  if (backupTimer !== null) {
    clearTimeout(backupTimer);
    backupTimer = null;
  }
}

function scheduleNext(project: ProjectContext): void {
  const freq = resolveBackupFrequency(project.config.backup_frequency_minutes);
  if (freq === null) return;
  const intervalMs = freq * 60_000;
  backupTimer = setTimeout(() => {
    backupTimer = null;
    try {
      maybeAutoBackup(project);
    } catch (err) {
      console.error("[backup] 自动备份检查失败:", err);
    }
    try {
      tickHooks.onTick?.(project);
    } catch (err) {
      console.error("[backup] 定时器钩子失败:", err);
    }
    scheduleNext(project);
  }, intervalMs);
  (backupTimer as { unref?: () => void }).unref?.();
}

export function writeProjectFilesFromBackup(
  dir: string,
  entries: Record<string, Uint8Array>,
  opts: {
    keepId?: string;
    name?: string;
    kind?: WorkspaceKind;
    snapshotFileName?: string;
  } = {},
): void {
  const targetNames = [...PROJECT_EXPORT_FILE_NAMES, ...PROJECT_EXPORT_OPTIONAL_FILE_NAMES];
  const replaced: string[] = [];
  try {
    const parsedProject = JSON.parse(new TextDecoder().decode(entries[PROJECT_FILE_NAME])) as Record<string, unknown>;
    const nextProject = {
      ...parsedProject,
      ...(opts.keepId !== undefined ? { id: opts.keepId } : {}),
      ...(opts.name !== undefined ? { name: opts.name } : {}),
      ...(opts.kind !== undefined ? { kind: opts.kind } : {}),
    };
    writeFileAtomic(join(dir, PROJECT_FILE_NAME), new TextEncoder().encode(`${JSON.stringify(nextProject, null, 2)}\n`));
    replaced.push(PROJECT_FILE_NAME);
    writeFileAtomic(join(dir, OUTLINE_FILE_NAME), entries[OUTLINE_FILE_NAME]);
    replaced.push(OUTLINE_FILE_NAME);
    writeFileAtomic(join(dir, DATA_DB_FILE_NAME), entries[DATA_DB_FILE_NAME]);
    replaced.push(DATA_DB_FILE_NAME);
    for (const name of PROJECT_EXPORT_OPTIONAL_FILE_NAMES) {
      const bytes = entries[name];
      if (bytes !== undefined) {
        writeFileAtomic(join(dir, name), bytes);
      } else {
        try {
          unlinkSync(join(dir, name));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        }
      }
      replaced.push(name);
    }
  } catch (err) {
    const notReplaced = targetNames.filter((n) => !replaced.includes(n));
    console.error(
      `[backup] 覆盖文件替换失败（已替换: ${replaced.join(", ") || "无"}；未替换: ${notReplaced.join(", ") || "无"}${
        opts.snapshotFileName !== undefined ? `；覆盖前快照: ${opts.snapshotFileName}` : ""
      }）`,
      err,
    );
    throw err;
  }
}

export function overwriteProjectFiles(
  project: ProjectContext,
  entries: Record<string, Uint8Array>,
  opts: {
    name?: string;
    kind?: WorkspaceKind;
    snapshotFileName?: string;
  } = {},
): void {
  const dbPath = join(project.root, DATA_DB_FILE_NAME);
  closeDatabase(project.db);
  try {
    for (const suffix of ["-wal", "-shm"]) {
      try {
        unlinkSync(`${dbPath}${suffix}`);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }
    writeProjectFilesFromBackup(project.root, entries, {
      keepId: project.config.id,
      ...(opts.name !== undefined ? { name: opts.name } : {}),
      ...(opts.kind !== undefined ? { kind: opts.kind } : {}),
      ...(opts.snapshotFileName !== undefined ? { snapshotFileName: opts.snapshotFileName } : {}),
    });
    let active = openDatabase(dbPath);
    const out = ensureSchemaCompatible(active, project.root, dbPath);
    active = out.db;
    project.db = active;
    const restoredConfig = readProjectFile(project.root);
    if (restoredConfig === null) {
      throw new HttpError(500, "INTERNAL_ERROR", "覆盖后 project.json 读取失败");
    }
    project.config = restoredConfig;
  } catch (err) {
    let reopened = true;
    try {
      project.db = openDatabase(dbPath);
    } catch {
      reopened = false;
    }
    console.error(
      `[backup] 覆盖失败${opts.snapshotFileName !== undefined ? `，覆盖前快照: ${opts.snapshotFileName}` : ""}${
        reopened ? "，data.db 已恢复连接" : "，data.db 重连失败（连接悬挂，路由层将清空单例）"
      }`,
      err,
    );
    throw err;
  }
  startAutoBackup(project);
}

export function snapshotBookDir(dir: string): BackupEntry {
  const config = readProjectFile(dir);
  if (config === null) {
    throw new HttpError(500, "INTERNAL_ERROR", `目录不是项目（缺 project.json）: ${dir}`);
  }
  const db = openDatabase(join(dir, DATA_DB_FILE_NAME));
  try {
    return writeBackup({ root: dir, config, db });
  } finally {
    closeDatabase(db);
  }
}

function closeQuietly(fd: number | undefined): void {
  if (fd === undefined) return;
  try {
    closeSync(fd);
  } catch {
    return;
  }
}

function writeFileAtomic(filePath: string, data: Uint8Array): void {
  const tmpPath = join(dirname(filePath), `.${basename(filePath)}.restore-tmp`);
  let fd: number | undefined;
  try {
    try {
      unlinkSync(tmpPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    fd = openSync(tmpPath, "wx", 0o644);
    writeFileSync(fd, data);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmpPath, filePath);
  } catch (err) {
    closeQuietly(fd);
    throw err;
  }
}

export function restoreBackup(
  project: ProjectContext,
  fileName: string,
): { snapshot: Pick<BackupEntry, "fileName" | "createdAt"> } {
  assertBackupFileNameFormat(fileName);
  const backupPath = join(project.root, BACKUPS_DIR_NAME, fileName);
  if (!existsSync(backupPath)) {
    throw new HttpError(404, "VALIDATION_ERROR", `备份不存在: ${fileName}`);
  }

  const snapshot = writeBackup(project);

  const zip = readFileSync(backupPath);
  const { entries, kind } = validateBackupPackage(zip);

  const currentKind = resolveWorkspaceKind(project.config.kind);
  assertBackupKindMatches(kind, currentKind);

  overwriteProjectFiles(project, entries, {
    name: basename(project.root),
    kind: currentKind,
    snapshotFileName: snapshot.fileName,
  });

  return {
    snapshot: { fileName: snapshot.fileName, createdAt: snapshot.createdAt },
  };
}
