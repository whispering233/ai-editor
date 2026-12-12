import { Hono } from "hono";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import {
  cloudConfigPutReqSchema,
  cloudImportBookReqSchema,
  cloudPullReqSchema,
  cloudPushReqSchema,
  PROJECT_EXPORT_FILE_NAMES,
  PROJECT_EXPORT_OPTIONAL_FILE_NAMES,
} from "@whispering233/ai-editor-shared/schemas";
import type {
  CloudConfigPutResult,
  CloudImportBookResult,
  CloudPullResult,
  CloudPushResult,
  CloudRemoteBook,
  CloudRemoteBooksResult,
  CloudStatus,
  CloudTestResult,
} from "@whispering233/ai-editor-shared";
import { MAX_DEVICE_NAME_LENGTH, parseBackupFileName, sanitizeDeviceName } from "@whispering233/ai-editor-shared";
import { cloudImportBookResSchema, cloudRemoteBooksResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody } from "../json-body.js";
import { HttpError, okParsed, okShared } from "../middleware/error.js";
import { getCurrentProject, requireCurrentProject } from "../project-context.js";
import { currentDeviceName } from "../cloud/device.js";
import {
  configuredDeviceName,
  readAutoPush,
  readBookState,
  readWebdavConfig,
  requireWebdav,
  writeBookState,
  writeCloudConfig,
} from "../cloud/state.js";
import { startAutoBackup, validateBackupPackage, writeProjectFilesFromBackup, writeRawBackupFile } from "../backup.js";
import { disposeProjectRuntime, hasActiveStream } from "../chat-runtime.js";
import { cloudFileSet, computeCloudSync, findExistingCloudDir, pullBackup, pushBackup, toCloudBackups } from "../cloud/sync.js";
import { CLOUD_WORK_DIR, createWebdavClient, type DavEntry } from "../cloud/webdav.js";
import { findBookDirById, getProjectRoot, isBookNameValid, requireProjectRoot, uniqueBookDir } from "../workspace.js";

export const cloudRoutes = new Hono();

export const WEBDAV_WRITE_TEST_FILE = ".tmp-ai-editor-writetest";
export const WEBDAV_WRITE_TEST_DIR = ".tmp-ai-editor-writetest-dir";

function normalizeWebdavUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "WebDAV 地址不是合法 URL（示例：https://dav.jianguoyun.com/dav/ai-editor）",
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError(400, "VALIDATION_ERROR", `WebDAV 地址只接受 http/https（当前：${parsed.protocol}）`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "WebDAV 地址不得内嵌用户名/密码（如 https://user:pw@host/dav）——请分别填到用户名与应用密码字段",
    );
  }
  return parsed.toString().replace(/\/+$/, "");
}

cloudRoutes.get("/status", async (c) => {
  const webdav = readWebdavConfig();
  const project = getCurrentProject();
  let remote: CloudStatus["remote"] = null;
  let rawEntries: DavEntry[] = [];
  let errorCode: string | undefined;
  if (webdav !== null && project !== null) {
    try {
      const client = createWebdavClient(webdav);
      const state = readBookState(project.config.id);
      const dirName = await findExistingCloudDir(client, project, state?.dirName);
      rawEntries = dirName === null ? [] : ((await client.list(dirName)) ?? []);
      remote = { dirName, backups: toCloudBackups(rawEntries) };
    } catch (err) {
      errorCode = err instanceof HttpError ? err.code : "CLOUD_UNREACHABLE";
    }
  }
  const { local, state } = computeCloudSync(
    project,
    webdav !== null,
    remote === null ? null : { files: cloudFileSet(rawEntries) },
  );
  const payload: CloudStatus = {
    configured: webdav !== null,
    url: webdav?.url ?? null,
    username: webdav?.username ?? null,
    device: currentDeviceName(),
    deviceConfigured: configuredDeviceName() !== null,
    autoPush: readAutoPush(),
    projectId: project?.config.id ?? null,
    remote,
    local,
    state,
    ...(errorCode !== undefined ? { errorCode } : {}),
  };
  return c.json(okShared<CloudStatus>(payload));
});

cloudRoutes.post("/pull", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, cloudPullReqSchema, { emptyAs: "object" });
  if (hasActiveStream(project.root)) {
    throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再从云端拉取");
  }
  const result = await pullBackup(project, {
    ...(data.file_name !== undefined ? { fileName: data.file_name } : {}),
  });
  disposeProjectRuntime();
  return c.json(okShared<CloudPullResult>(result));
});

cloudRoutes.put("/config", async (c) => {
  const parsed = await parseJsonBody(c, cloudConfigPutReqSchema, { emptyAs: "object" });

  const url = parsed.url === undefined ? undefined : parsed.url.trim() === "" ? null : normalizeWebdavUrl(parsed.url.trim());
  const username = parsed.username === undefined ? undefined : parsed.username.trim();
  const password = parsed.password === undefined || parsed.password === "" ? undefined : parsed.password;
  let device: string | null | undefined;
  if (parsed.device !== undefined) {
    if (parsed.device.trim() === "") {
      device = null;
    } else {
      const sanitized = sanitizeDeviceName(parsed.device);
      if (sanitized === null) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          `设备名非法（trim 后 1-${MAX_DEVICE_NAME_LENGTH} 字符，禁连字符 \`-\` 与路径分隔符/保留字符）`,
        );
      }
      device = sanitized;
    }
  }

  writeCloudConfig({
    ...(url !== undefined ? { url } : {}),
    ...(username !== undefined ? { username } : {}),
    ...(password !== undefined ? { password } : {}),
    ...(device !== undefined ? { device } : {}),
    ...(parsed.autoPush !== undefined ? { autoPush: parsed.autoPush } : {}),
  });

  const project = getCurrentProject();
  if (project !== null) startAutoBackup(project);

  const payload: CloudConfigPutResult = { saved: true };
  return c.json(okShared<CloudConfigPutResult>(payload));
});

cloudRoutes.post("/push", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, cloudPushReqSchema, { emptyAs: "object" });
  const result = await pushBackup(project, {
    ...(data.file_name !== undefined ? { fileName: data.file_name } : {}),
    ...(data.force !== undefined ? { force: data.force } : {}),
  });
  return c.json(okShared<CloudPushResult>(result));
});

cloudRoutes.post("/test", async (c) => {
  const webdav = requireWebdav();
  const client = createWebdavClient(webdav);

  const entries = await client.list("");
  let created = false;
  if (entries === null) {
    created = await client.ensureWorkingRoot();
    if ((await client.list("")) === null) {
      throw new HttpError(
        502,
        "CLOUD_UNREACHABLE",
        `云盘目录不存在且创建失败：${webdav.url}（请确认地址指向你自己的 WebDAV 根目录，坚果云为 https://dav.jianguoyun.com/dav；若地址多带了一层不存在的子目录，先删掉它再测）`,
      );
    }
  }
  let probeDir: string | null = null;
  try {
    await client.removeDir(WEBDAV_WRITE_TEST_DIR).catch(() => undefined);
    await client.mkcol(WEBDAV_WRITE_TEST_DIR);
    probeDir = WEBDAV_WRITE_TEST_DIR;
  } catch (err) {
    console.error("[cloud] 工作子目录创建失败，探针退回根目录写法:", err);
  }
  const probePath = probeDir === null ? WEBDAV_WRITE_TEST_FILE : `${probeDir}/${WEBDAV_WRITE_TEST_FILE}`;
  await client.put(probePath, new TextEncoder().encode("ai-editor webdav write test"));
  let leftover = false;
  try {
    await client.remove(probePath);
  } catch (err) {
    leftover = true;
    console.error("[cloud] 测试文件删除失败（云盘可能不允许删除；凭据本身正常）:", err);
  }
  if (probeDir !== null && !leftover) {
    try {
      await client.removeDir(probeDir);
    } catch (err) {
      console.error("[cloud] 测试目录删除失败（空目录残留，下次「测试连接」会再清一次）:", err);
    }
  }

  const payload: CloudTestResult = { connected: true, baseUrl: webdav.url, created, ...(leftover ? { leftoverWriteTestFile: true } : {}) };
  return c.json(okShared<CloudTestResult>(payload));
});

function parseCloudBookDirName(dirName: string): { name: string | null; projectId: string } | null {
  const match = /^(?:(.+)-)?(proj-[A-Za-z0-9_-]{21})$/.exec(dirName);
  if (match === null) return null;
  const name = match[1] === undefined || match[1] === CLOUD_WORK_DIR ? null : match[1];
  return { name, projectId: match[2] as string };
}

function importSyncBaseline(bookDir: string): string {
  let baseline = Date.now();
  for (const name of [...PROJECT_EXPORT_FILE_NAMES, ...PROJECT_EXPORT_OPTIONAL_FILE_NAMES]) {
    try {
      baseline = Math.max(baseline, Math.ceil(statSync(join(bookDir, name)).mtimeMs));
    } catch {
      continue;
    }
  }
  return new Date(baseline).toISOString();
}

cloudRoutes.get("/remote-books", async (c) => {
  const webdav = requireWebdav();
  const client = createWebdavClient(webdav);
  const rootEntries = await client.list("");
  if (rootEntries === null) {
    const empty: CloudRemoteBooksResult = { books: [] };
    return okParsed(c, cloudRemoteBooksResSchema, empty, "remote books");
  }
  const root = getProjectRoot();
  const books: CloudRemoteBook[] = [];
  for (const dir of rootEntries.filter((entry) => entry.isCollection)) {
    const entries = (await client.list(dir.name)) ?? [];
    const parsed = parseCloudBookDirName(dir.name);
    books.push({
      dirName: dir.name,
      name: parsed?.name ?? null,
      projectId: parsed?.projectId ?? null,
      localExists: parsed !== null && root !== null && findBookDirById(root, parsed.projectId) !== null,
      backups: toCloudBackups(entries),
    });
  }
  const payload: CloudRemoteBooksResult = { books };
  return okParsed(c, cloudRemoteBooksResSchema, payload, "remote books");
});

cloudRoutes.post("/import-book", async (c) => {
  const webdav = requireWebdav();
  const data = await parseJsonBody(c, cloudImportBookReqSchema, { emptyAs: "object" });
  const root = requireProjectRoot();
  if (data.dir_name.trim() === "" || /[/\\]|\.\./.test(data.dir_name) || !isBookNameValid(data.dir_name)) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `云端目录名非法（须为不含路径分隔符与 .. 的单段名）: ${data.dir_name}`,
    );
  }
  if (data.file_name !== undefined && parseBackupFileName(data.file_name) === null) {
    throw new HttpError(400, "VALIDATION_ERROR", `备份文件名不在白名单内: ${data.file_name}`);
  }

  const client = createWebdavClient(webdav);
  const entries = await client.list(data.dir_name);
  if (entries === null) {
    throw new HttpError(404, "CLOUD_FILE_NOT_FOUND", `云端没有这个书目录: ${data.dir_name}`);
  }
  const backups = toCloudBackups(entries);
  const head = backups[0] ?? null;
  const target =
    data.file_name === undefined ? head : (backups.find((entry) => entry.fileName === data.file_name) ?? null);
  if (target === null) {
    throw new HttpError(
      404,
      "CLOUD_FILE_NOT_FOUND",
      data.file_name === undefined
        ? `云端书目录里没有可导入的备份: ${data.dir_name}`
        : `云端那份备份已不存在: ${data.file_name}`,
    );
  }
  const bytes = await client.get(`${data.dir_name}/${target.fileName}`);
  if (bytes === null) {
    throw new HttpError(404, "CLOUD_FILE_NOT_FOUND", `云端那份备份已不存在: ${target.fileName}`);
  }

  const validated = validateBackupPackage(new Uint8Array(bytes));
  const declaredId = parseCloudBookDirName(data.dir_name)?.projectId ?? null;
  if (declaredId !== null && declaredId !== validated.projectId) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `云端目录与备份内容不是同一本书（目录名声明 id: ${declaredId}，备份包内 id: ${validated.projectId}）——请确认选对了书目录`,
    );
  }
  if (findBookDirById(root, validated.projectId) !== null) {
    throw new HttpError(
      409,
      "PROJECT_ALREADY_EXISTS",
      `本机书架已有这本书（id: ${validated.projectId}）——打开它自己同步即可，不重复导入`,
    );
  }

  const candidate = parseCloudBookDirName(data.dir_name)?.name ?? validated.projectName.trim();
  const bookDir = uniqueBookDir(root, isBookNameValid(candidate) ? candidate : data.dir_name, validated.kind);
  try {
    mkdirSync(bookDir, { recursive: true });
    writeProjectFilesFromBackup(bookDir, validated.entries, { name: basename(bookDir) });
    writeRawBackupFile(bookDir, target.fileName, bytes);
    writeBookState(validated.projectId, {
      dirName: data.dir_name,
      lastPushedFileName: target.fileName,
      lastSeenHeadFileName: head?.fileName ?? target.fileName,
      lastSyncAt: importSyncBaseline(bookDir),
      lastSeenCloudFiles: cloudFileSet(entries),
    });
  } catch (err) {
    rmSync(bookDir, { recursive: true, force: true });
    throw err;
  }

  const payload: CloudImportBookResult = {
    imported: true,
    id: validated.projectId,
    path: bookDir,
    name: basename(bookDir),
    fileName: target.fileName,
    size: bytes.length,
  };
  return okParsed(c, cloudImportBookResSchema, payload, "import book");
});
