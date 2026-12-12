import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeJsonAtomic } from "@whispering233/ai-editor-db";
import {
  sanitizeDeviceName,
  type CloudBookSyncState,
  type CloudConfigFile,
  type CloudWebdavConfig,
} from "@whispering233/ai-editor-shared";
import { HttpError } from "../middleware/error.js";

const CLOUD_CONFIG_RELATIVE_PATH = join(".ai-editor", "cloud.json");

const CLOUD_CONFIG_FILE_MODE = 0o600;

let cloudRoot: string | null = null;

export function initCloudState(root: string | null): void {
  cloudRoot = root;
}

export function cloudConfigPath(): string | null {
  return cloudRoot === null ? null : join(cloudRoot, CLOUD_CONFIG_RELATIVE_PATH);
}

export function readCloudFile(): CloudConfigFile | null {
  const path = cloudConfigPath();
  if (path === null) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof parsed === "object" && parsed !== null ? (parsed as CloudConfigFile) : null;
  } catch {
    return null;
  }
}

export function readWebdavConfig(): CloudWebdavConfig | null {
  const raw = readCloudFile()?.webdav;
  if (typeof raw !== "object" || raw === null) return null;
  const { url, username, password, device } = raw as Partial<CloudWebdavConfig>;
  if (typeof url !== "string" || url.trim() === "") return null;
  if (typeof username !== "string" || username.trim() === "") return null;
  if (typeof password !== "string" || password === "") return null;
  return {
    url: url.trim(),
    username: username.trim(),
    password,
    ...(typeof device === "string" && device.trim() !== "" ? { device: device.trim() } : {}),
  };
}

const CLOUD_NOT_CONFIGURED_MESSAGE = "云盘未配置：请先在设置页填写 WebDAV 地址与用户名/应用密码";

export function requireWebdav(): CloudWebdavConfig {
  const webdav = readWebdavConfig();
  if (webdav === null) throw new HttpError(409, "CLOUD_NOT_CONFIGURED", CLOUD_NOT_CONFIGURED_MESSAGE);
  return webdav;
}

export function readAutoPush(): boolean {
  return readCloudFile()?.autoPush === true;
}

export function configuredDeviceName(): string | null {
  const webdav = readCloudFile()?.webdav;
  const device = webdav?.device;
  if (typeof device !== "string") return null;
  const sanitized = sanitizeDeviceName(device);
  if (sanitized === null) return null;
  return equalsCredential(sanitized, webdav?.password) ? null : sanitized;
}

export function equalsCredential(value: string, password: string | undefined): boolean {
  if (typeof password !== "string" || password === "") return false;
  return value === password || value === password.trim();
}

export type CloudBookState = CloudBookSyncState;

export type CloudBooksState = Record<string, CloudBookState>;

export function readBooksState(): CloudBooksState {
  const raw = readCloudFile()?.books;
  if (typeof raw !== "object" || raw === null) return {};
  const out: CloudBooksState = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "object" && value !== null) out[key] = value as CloudBookState;
  }
  return out;
}

export function readBookState(projectId: string): CloudBookState | null {
  return readBooksState()[projectId] ?? null;
}

export function writeBookState(projectId: string, patch: CloudBookState): void {
  const path = cloudConfigPath();
  if (path === null) {
    throw new HttpError(500, "INTERNAL_ERROR", "创作根未初始化（startServer 未调用 initCloudState）");
  }
  const current = (readCloudFile() ?? {}) as CloudConfigFile & Record<string, unknown>;
  const books = readBooksState();
  const nextBook = { ...(books[projectId] ?? {}), ...patch };
  const next: Record<string, unknown> = { ...current, books: { ...books, [projectId]: nextBook } };
  mkdirSync(dirname(path), { recursive: true });
  writeJsonAtomic(path, next, { mode: CLOUD_CONFIG_FILE_MODE });
}

export function deleteBookState(projectId: string): void {
  try {
    const path = cloudConfigPath();
    if (path === null) return;
    const current = readCloudFile();
    if (current === null) return;
    const books = readBooksState();
    if (books[projectId] === undefined) return;
    const nextBooks = { ...books };
    delete nextBooks[projectId];
    mkdirSync(dirname(path), { recursive: true });
    writeJsonAtomic(path, { ...current, books: nextBooks }, { mode: CLOUD_CONFIG_FILE_MODE });
  } catch (err) {
    console.error(`[cloud] 清理书籍同步状态失败（该书已删除，不影响删除结果）: ${projectId}`, err);
  }
}

export interface CloudConfigPatch {
  url?: string | null;
  username?: string | null;
  password?: string | null;
  device?: string | null;
  autoPush?: boolean;
}

export function writeCloudConfig(patch: CloudConfigPatch): void {
  const path = cloudConfigPath();
  if (path === null) {
    throw new HttpError(500, "INTERNAL_ERROR", "创作根未初始化（startServer 未调用 initCloudState）");
  }
  const current = (readCloudFile() ?? {}) as CloudConfigFile & Record<string, unknown>;
  const currentWebdav = (typeof current.webdav === "object" && current.webdav !== null
    ? current.webdav
    : {}) as Partial<CloudWebdavConfig>;

  const pick = (next: string | null | undefined, prev: string | undefined): string =>
    next === undefined ? (prev ?? "") : (next ?? "");

  const url = pick(patch.url, currentWebdav.url);
  const username = pick(patch.username, currentWebdav.username);
  const password = pick(patch.password, currentWebdav.password);
  const effectivePassword = url === "" && username === "" ? "" : password;
  const device = patch.device === undefined ? currentWebdav.device : (patch.device ?? undefined);
  const hasDevice = typeof device === "string" && device !== "";
  if (hasDevice && equalsCredential(device, effectivePassword)) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "设备名不能与 WebDAV 应用密码相同（它会写进备份文件名并上传到云盘）",
    );
  }

  const next: Record<string, unknown> = { ...current };
  if (url === "" && username === "" && effectivePassword === "") {
    if (hasDevice) next.webdav = { url: "", username: "", password: "", device };
    else delete next.webdav;
  } else {
    next.webdav = { url, username, password: effectivePassword, ...(hasDevice ? { device } : {}) };
  }
  next.autoPush = patch.autoPush ?? current.autoPush === true;

  mkdirSync(dirname(path), { recursive: true });
  writeJsonAtomic(path, next, { mode: CLOUD_CONFIG_FILE_MODE });
}
