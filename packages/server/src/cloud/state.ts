import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeJsonAtomic } from "@whispering233/ai-editor-db";
import {
  sanitizeDeviceName,
  type CloudBookSyncState,
  type CloudConfigFile,
  type CloudWebdavConfig,
} from "@whispering233/ai-editor-shared";
import { HttpError, internalError, validationError } from "../middleware/error.js";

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

function requireCloudConfigPath(): string {
  const path = cloudConfigPath();
  if (path === null) {
    throw internalError("创作根未初始化（startServer 未调用 initCloudState）");
  }
  return path;
}

function writeCloudFile(path: string, next: Record<string, unknown>): void {
  mkdirSync(dirname(path), { recursive: true });
  writeJsonAtomic(path, next, { mode: CLOUD_CONFIG_FILE_MODE });
}

export function writeBookState(projectId: string, patch: CloudBookState): void {
  const path = requireCloudConfigPath();
  const current = (readCloudFile() ?? {}) as CloudConfigFile & Record<string, unknown>;
  const books = readBooksState();
  const nextBook = { ...(books[projectId] ?? {}), ...patch };
  writeCloudFile(path, { ...current, books: { ...books, [projectId]: nextBook } });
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
    writeCloudFile(path, { ...current, books: nextBooks });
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

interface WebdavPatchValues {
  url: string;
  username: string;
  password: string;
  device: string | undefined;
}

interface NormalizedWebdav {
  effectivePassword: string;
  device: string | undefined;
  stored: CloudWebdavConfig | null;
}

function mergeWebdavPatch(
  currentWebdav: Partial<CloudWebdavConfig>,
  patch: CloudConfigPatch,
): WebdavPatchValues {
  return {
    url: patch.url === undefined ? (currentWebdav.url ?? "") : (patch.url ?? ""),
    username:
      patch.username === undefined ? (currentWebdav.username ?? "") : (patch.username ?? ""),
    password:
      patch.password === undefined ? (currentWebdav.password ?? "") : (patch.password ?? ""),
    device: patch.device === undefined ? currentWebdav.device : (patch.device ?? undefined),
  };
}

function normalizeWebdavForStorage(values: WebdavPatchValues): NormalizedWebdav {
  const effectivePassword =
    values.url === "" && values.username === "" ? "" : values.password;
  const device =
    typeof values.device === "string" && values.device !== "" ? values.device : undefined;
  if (values.url === "" && values.username === "" && effectivePassword === "") {
    return {
      effectivePassword,
      device,
      stored:
        device === undefined ? null : { url: "", username: "", password: "", device },
    };
  }
  return {
    effectivePassword,
    device,
    stored: {
      url: values.url,
      username: values.username,
      password: effectivePassword,
      ...(device === undefined ? {} : { device }),
    },
  };
}

export function writeCloudConfig(patch: CloudConfigPatch): void {
  const path = requireCloudConfigPath();
  const current = (readCloudFile() ?? {}) as CloudConfigFile & Record<string, unknown>;
  const currentWebdav = (typeof current.webdav === "object" && current.webdav !== null
    ? current.webdav
    : {}) as Partial<CloudWebdavConfig>;

  const normalized = normalizeWebdavForStorage(mergeWebdavPatch(currentWebdav, patch));
  if (
    normalized.device !== undefined &&
    equalsCredential(normalized.device, normalized.effectivePassword)
  ) {
    throw validationError("设备名不能与 WebDAV 应用密码相同（它会写进备份文件名并上传到云盘）");
  }

  const next: Record<string, unknown> = { ...current };
  if (normalized.stored === null) {
    delete next.webdav;
  } else {
    next.webdav = normalized.stored;
  }
  next.autoPush = patch.autoPush ?? current.autoPush === true;

  writeCloudFile(path, next);
}
