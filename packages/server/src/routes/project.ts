import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { Hono, type Context } from "hono";
import { ZodError } from "zod";
import { strToU8, zipSync, type Zippable } from "fflate";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import type {
  ProjectFileConfig,
  ProjectListBook,
  ProjectListUnreadable,
  VisibleOutlineNumbering,
  WorkspaceKind,
} from "@whispering233/ai-editor-shared";
import {
  resolveNovelRange,
  attachmentDisposition,
  buildEpubEntries,
  buildNovelDocxBlocks,
  buildNovelDocxEntries,
  DOCX_MIME_TYPE,
  buildNovelChapterMarkdown,
  buildNovelExportEntries,
  buildNovelTxt,
  buildNovelTxtBlocks,
  mapProjectFileToConfig,
  novelDocxFileName,
  novelEpubFileName,
  novelExportZipFileName,
  novelTxtFileName,
  numberVisibleOutline,
  orderVisibleChapters,
  resolveAuthor,
  resolveWorkspaceKind,
  MAX_PROMPT_OVERRIDE_CHARS,
  WORKSPACE_KINDS,
} from "@whispering233/ai-editor-shared";
import { SchemaVersionError, type MigrationResult, type Db } from "@whispering233/ai-editor-db";
import { closeDatabase, openDatabase } from "@whispering233/ai-editor-db";
import { OUTLINE_FILE_NAME } from "@whispering233/ai-editor-db";
import { PROJECT_FILE_NAME } from "@whispering233/ai-editor-db";
import { DATA_DB_FILE_NAME } from "@whispering233/ai-editor-db";
import {
  agentsFileMtimeIso,
  findOutlineNode,
  getDocumentTexts,
  readAgentsFile,
  readOutlineFile,
  readProjectFile,
  writeAgentsFile,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import { nowIso } from "@whispering233/ai-editor-db";
import {
  projectAgentsGetResSchema,
  projectAgentsPutReqSchema,
  projectAgentsPutResSchema,
  projectBackupRenameReqSchema,
  projectBackupReqSchema,
  projectConfigUpdateReqSchema,
  projectCreateReqSchema,
  projectDeleteReqSchema,
  projectExportNovelRangeQuerySchema,
  projectExportNovelTxtQuerySchema,
  projectListResSchema,
  projectOpenReqSchema,
  projectPromptsPutReqSchema,
  projectPromptsResSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { projectBackupRestoreResSchema, projectCloseResSchema, projectConfigUpdateResSchema, projectCreateResSchema, projectDeleteResSchema, projectImportResSchema, projectOpenResSchema, projectRenameResSchema } from "@whispering233/ai-editor-shared/schemas";
import type { BackupEntry, ProjectConfig } from "@whispering233/ai-editor-shared";
import { BUILTIN_PROMPTS } from "@whispering233/ai-editor-agent";
import { readBookPrompts, readLegacyPrompts, writeBookPrompts, promptKeysFor } from "../prompts-config.js";
import { disposeProjectRuntime, hasActiveStream } from "../chat-runtime.js";
import { assertBackupKindMatches, createBackupZip, listBackups, overwriteProjectFiles, renameBackup, restoreBackup, snapshotBookDir, validateBackupPackage, writeBackup, writeProjectFilesFromBackup } from "../backup.js";
import { parseJsonBody, parseQuery } from "../json-body.js";
import { HttpError, okParsed, okShared } from "../middleware/error.js";
import { assertWorkspaceKind } from "../middleware/kind.js";
import {
  closeProject,
  getCurrentProject,
  initProject,
  openProjectDatabase,
  requireCurrentProject,
  rethrowGuardingDanglingProject,
  setCurrentProject,
  type ProjectContext,
} from "../project-context.js";
import { autoPushAfterManualBackup, autoPushOnClose } from "../cloud/auto-push.js";
import { deleteBookState, readBookState, readWebdavConfig } from "../cloud/state.js";
import { pushBackup, renameCloudDir } from "../cloud/sync.js";
import { createWebdavClient } from "../cloud/webdav.js";
import { logSoftDeleteReconcile, reconcileSoftDelete } from "../consistency.js";
import { clearLastProject, writeLastProject } from "../last-project.js";
import { workspaceDirOf } from "../workspace-dirs.js";
import {
  findBookDirById,
  getProjectRoot,
  isBookNameValid,
  listWorkspaceDir,
  requireProjectRoot,
  resolveProjectDir,
  uniqueBookDir,
} from "../workspace.js";

export const projectRoutes = new Hono();

projectRoutes.post("/create", async (c) => {
  const data = await parseJsonBody(c, projectCreateReqSchema);
  const { path: rawPath, config } = data;

  if (config?.author_id !== undefined) {
    if (resolveWorkspaceKind(config.kind) !== "practice") {
      throw new HttpError(400, "VALIDATION_ERROR", "author_id 仅练习工作区（kind = practice）可传");
    }
    if (resolveAuthor(config.author_id) === null) {
      throw new HttpError(400, "VALIDATION_ERROR", `未知的预置作家 id: ${config.author_id}`);
    }
  }

  if (!isAbsolute(rawPath)) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", "path 必须是绝对路径");
  }
  const resolved = resolve(rawPath);
  try {
    mkdirSync(resolved, { recursive: true });
  } catch {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `目录创建失败: ${resolved}`);
  }
  const dir = resolveProjectDir(resolved);

  if (readProjectFile(dir) !== null) {
    throw new HttpError(409, "PROJECT_ALREADY_EXISTS", `目录已是项目（含 project.json），请用 open 打开: ${dir}`);
  }

  const project = initProject(dir, config);

  closeProject(project);

  return okParsed(c, projectCreateResSchema, {
      id: project.config.id,
      path: dir,
      created: true as const,
    }, "project create");
});

projectRoutes.post("/open", async (c) => {
  const data = await parseJsonBody(c, projectOpenReqSchema);
  const dir = resolveProjectDir(data.path);

  const config = readProjectFile(dir);
  if (config === null) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `目标目录不含 project.json，不是项目: ${dir}`);
  }

  try {
    let activeDb: Db;
    let result: MigrationResult;
    try {
      ({ db: activeDb, result } = openProjectDatabase(dir));
    } catch (err) {
      if (err instanceof SchemaVersionError) {
        throw new HttpError(409, "PROJECT_VERSION_NEWER", err.message);
      }
      throw err;
    }

    const prev = getCurrentProject();
    if (prev !== null && prev.db !== activeDb) {
      closeProject(prev);
    }
    const project: ProjectContext = { root: dir, config, db: activeDb };
    setCurrentProject(project);
    const lastRoot = getProjectRoot();
    if (lastRoot !== null) {
      writeLastProject(lastRoot, dir);
    }
    logSoftDeleteReconcile(reconcileSoftDelete(project));

    return okParsed(c, projectOpenResSchema, {
        id: config.id,
        name: config.name,
        language: config.language,
        config: mapProjectFileToConfig(config),
        ...(result.rebuilt ? { rebuilt: true, fromVersion: result.fromVersion } : {}),
        ...(result.migrated ? { migrated: true, fromVersion: result.fromVersion } : {}),
      }, "project open");
  } catch (err) {
    rethrowGuardingDanglingProject(err);
  }
});

projectRoutes.get("/list", (c) => {
  const root = requireProjectRoot();
  const scanned = WORKSPACE_KINDS.map((kind) => listWorkspaceDir(kind, root));
  const books = scanned
    .flatMap((result) => result.books)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const unreadable = scanned.flatMap((result) => result.unreadable);
  return listResponse(c, { rootPath: root, books, unreadable });
});

function listResponse(
  c: Context,
  result: { rootPath: string; books: ProjectListBook[]; unreadable: ProjectListUnreadable[] },
) {
  return okParsed(c, projectListResSchema, result, "list");
}

projectRoutes.post("/close", (c) => {
  const project = getCurrentProject();
  if (project !== null) {
    void autoPushOnClose(project);
    closeProject(project);
    setCurrentProject(null);
  }
  return okParsed(c, projectCloseResSchema, { saved: true as const }, "project close");
});

projectRoutes.get("/export", (c) => {
  const project = requireCurrentProject();
  const dir = project.root;

  for (const f of [PROJECT_FILE_NAME, OUTLINE_FILE_NAME, DATA_DB_FILE_NAME]) {
    if (!existsSync(join(dir, f))) {
      throw new HttpError(500, "INTERNAL_ERROR", `项目数据文件缺失，无法导出: ${f}`);
    }
  }

  const zipData = createBackupZip(project);

  const fileName = `${project.config.name}.zip`;
  c.header("Content-Type", "application/zip");
  c.header("Content-Disposition", attachmentDisposition(fileName, "book.zip"));
  return c.body(zipData);
});

type NovelRangeQuery = { from_chapter_id?: string; to_chapter_id?: string };

function loadNovelExportSource(query: NovelRangeQuery) {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "novel");
  const outline = readOutlineFile(project.root);
  const numbering = numberVisibleOutline(outline);
  if (numbering.chapters.length === 0) throw new HttpError(400, "VALIDATION_ERROR", "本书还没有章节");
  const texts = getDocumentTexts(
    project.db,
    "chapter",
    numbering.chapters.map((chapter) => chapter.chapterId),
  );
  return { project, outline, numbering, texts, keep: resolveExportRange(numbering, query) };
}

function resolveExportRange(
  numbering: VisibleOutlineNumbering,
  query: NovelRangeQuery,
): ReadonlySet<string> | undefined {
  if (query.from_chapter_id === undefined && query.to_chapter_id === undefined) return undefined;
  const result = resolveNovelRange(numbering, {
    ...(query.from_chapter_id === undefined ? {} : { fromChapterId: query.from_chapter_id }),
    ...(query.to_chapter_id === undefined ? {} : { toChapterId: query.to_chapter_id }),
  });
  if (result.ok) return result.chapterIds;
  const messages = {
    chapter_not_found: "章区间指向的章不存在或不可见（只能选可见章）",
    reversed: "章区间的终点早于起点",
  } as const;
  throw new HttpError(400, "VALIDATION_ERROR", messages[result.reason]);
}

function zipDownload(
  c: Context,
  entries: readonly { path: string; content: string; store?: boolean }[],
  contentType: string,
  fileName: string,
  fallback: string,
) {
  const zipEntries: Zippable = {};
  for (const entry of entries) {
    zipEntries[entry.path] =
      entry.store === true ? [strToU8(entry.content), { level: 0 }] : strToU8(entry.content);
  }
  c.header("Content-Type", contentType);
  c.header("Content-Disposition", attachmentDisposition(fileName, fallback));
  return c.body(zipSync(zipEntries, { level: 6 }));
}

projectRoutes.get("/export-novel", (c) => {
  const { project, outline, numbering, texts, keep } = loadNovelExportSource(
    parseQuery(c, projectExportNovelRangeQuerySchema),
  );
  const entries = buildNovelExportEntries(project.config.name, numbering, outline, keep).map((entry) => ({
    path: entry.path,
    content: entry.kind === "dir" ? "" : buildNovelChapterMarkdown(entry.chapterLabel, entry.chapterTitle, texts.get(entry.chapterId) ?? ""),
  }));
  return zipDownload(c, entries, "application/zip", novelExportZipFileName(project.config.name), "book.zip");
});

projectRoutes.get("/export-novel-txt", (c) => {
  const query = parseQuery(c, projectExportNovelTxtQuerySchema);
  const layout = query.layout ?? "preserve";
  const { project, outline, numbering, texts, keep } = loadNovelExportSource(query);
  const fileName = novelTxtFileName(project.config.name, layout);
  c.header("Content-Type", "text/plain; charset=utf-8");
  c.header("Content-Disposition", attachmentDisposition(fileName, "book.txt"));
  return c.body(buildNovelTxt(buildNovelTxtBlocks(numbering, outline, texts, keep), layout));
});

projectRoutes.get("/export-novel-docx", (c) => {
  const { project, outline, numbering, texts, keep } = loadNovelExportSource(
    parseQuery(c, projectExportNovelRangeQuerySchema),
  );
  const entries = buildNovelDocxEntries(
    project.config.name,
    buildNovelDocxBlocks(numbering, outline, texts, keep),
    project.config.updated_at,
  );
  return zipDownload(c, entries, DOCX_MIME_TYPE, novelDocxFileName(project.config.name), "book.docx");
});

projectRoutes.get("/export-novel-epub", (c) => {
  const { project, outline, numbering, texts, keep } = loadNovelExportSource(
    parseQuery(c, projectExportNovelRangeQuerySchema),
  );
  const entries = buildEpubEntries({
    bookName: project.config.name,
    projectId: project.config.id,
    language: project.config.language,
    updatedAt: project.config.updated_at,
    numbering,
    outline,
    chapterTexts: texts,
    keepChapterIds: keep,
  });
  return zipDownload(c, entries, "application/epub+zip", novelEpubFileName(project.config.name), "book.epub");
});

export const MAX_IMPORT_SIZE = 50 * 1024 * 1024;

const FALLBACK_IMPORT_NAME = "导入的书籍";

function validateBookName(name: string): void {
  if (!name) {
    throw new HttpError(400, "VALIDATION_ERROR", "缺少书名字段 name");
  }
  if (!isBookNameValid(name)) {
    throw new HttpError(400, "VALIDATION_ERROR", "书名不能包含 /、\\ 或为 . / ..");
  }
}

projectRoutes.post("/import", async (c) => {
  const root = requireProjectRoot();

  const contentLength = Number(c.req.header("content-length") ?? "0");
  if (contentLength > MAX_IMPORT_SIZE) {
    throw new HttpError(400, "VALIDATION_ERROR", `备份包超过大小上限（${MAX_IMPORT_SIZE / 1024 / 1024}MB）`);
  }

  const body = await c.req.parseBody().catch(() => null);
  const requestedName = typeof body?.name === "string" ? body.name.trim() : "";
  const file = body?.file;
  if (!(file instanceof File)) {
    throw new HttpError(400, "VALIDATION_ERROR", "缺少文件字段 file（zip 备份包）");
  }
  if (file.size > MAX_IMPORT_SIZE) {
    throw new HttpError(400, "VALIDATION_ERROR", `备份包超过大小上限（${MAX_IMPORT_SIZE / 1024 / 1024}MB）`);
  }

  let entries: Record<string, Uint8Array>;
  let projectId: string;
  let projectName: string;
  let packageKind: WorkspaceKind;
  try {
    const validated = validateBackupPackage(new Uint8Array(await file.arrayBuffer()));
    entries = validated.entries;
    projectId = validated.projectId;
    projectName = validated.projectName;
    packageKind = validated.kind;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "VALIDATION_ERROR", "不是有效的项目备份包（zip 解析失败）");
  }

  let name: string;
  if (requestedName !== "") {
    validateBookName(requestedName);
    name = requestedName;
  } else {
    const backed = projectName.trim();
    name = isBookNameValid(backed) ? backed : FALLBACK_IMPORT_NAME;
  }

  const matched = findBookDirById(root, projectId);
  if (matched !== null) {
    const matchedDir = matched.dir;
    const dirKind = matched.kind;
    assertBackupKindMatches(packageKind, dirKind);
    const cur = getCurrentProject();
    const overwritesCurrent = cur !== null && cur.root === matchedDir;
    if (overwritesCurrent && hasActiveStream(cur.root)) {
      throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再导入覆盖");
    }
    if (overwritesCurrent) {
      try {
        const snapshot = writeBackup(cur);
        overwriteProjectFiles(cur, entries, {
          name: basename(matchedDir),
          kind: dirKind,
          snapshotFileName: snapshot.fileName,
        });
        disposeProjectRuntime();
      } catch (err) {
        rethrowGuardingDanglingProject(err);
      }
    } else {
      const snapshot = snapshotBookDir(matchedDir);
      writeProjectFilesFromBackup(matchedDir, entries, {
        keepId: projectId,
        name: basename(matchedDir),
        kind: dirKind,
        snapshotFileName: snapshot.fileName,
      });
    }
    return okParsed(c, projectImportResSchema, { imported: true as const, id: projectId, path: matchedDir, name: basename(matchedDir), mode: "restored" as const }, "project import");
  }

  const bookDir = uniqueBookDir(root, name, packageKind);
  try {
    mkdirSync(bookDir, { recursive: true });
    writeProjectFilesFromBackup(bookDir, entries, { name: basename(bookDir) });
  } catch (err) {
    rmSync(bookDir, { recursive: true, force: true });
    throw err;
  }

  return okParsed(c, projectImportResSchema, { imported: true as const, id: projectId, path: bookDir, name: basename(bookDir), mode: "new" as const }, "project import");
});

projectRoutes.get("/config", (c) => {
  const project = requireCurrentProject();
  return c.json(okShared<ProjectConfig>(mapProjectFileToConfig(project.config)));
});

projectRoutes.put("/config", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, projectConfigUpdateReqSchema);
  const {
    name,
    language,
    current_position,
    backup_frequency_minutes,
    deduction_nodes,
    premise,
    story_concept,
    logline,
  } = data;

  if (
    current_position !== undefined ||
    deduction_nodes !== undefined ||
    premise !== undefined ||
    story_concept !== undefined ||
    logline !== undefined
  ) {
    assertWorkspaceKind(project, "novel");
  }

  const loglineChanged = logline !== undefined && logline !== (project.config.logline ?? "");
  const premiseChanged = premise !== undefined && premise !== (project.config.premise ?? "");
  if ((loglineChanged || premiseChanged) && hasActiveStream(project.root)) {
    throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再改书级故事字段");
  }

  if (current_position !== undefined && current_position !== null) {
    const tree = readOutlineFile(project.root);
    const node = findOutlineNode(tree, current_position);
    if (!isVisibleNode(node)) {
      throw new HttpError(
        400,
        "OUTLINE_NODE_NOT_FOUND",
        `current_position 指向的大纲节点不存在或已软删: ${current_position}`,
      );
    }
    if (node.type !== "chapter") {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        `current_position 须指向章节点（卷/场景不承载写作进度）: ${current_position}`,
      );
    }
  }

  let normalizedDeductionNodes: string[] | undefined;
  if (deduction_nodes !== undefined) {
    const tree = readOutlineFile(project.root);
    const visibleChapters = orderVisibleChapters(tree);
    const visible = new Set(visibleChapters);
    for (const nodeId of deduction_nodes) {
      const node = findOutlineNode(tree, nodeId);
      if (!isVisibleNode(node)) {
        throw new HttpError(
          400,
          "OUTLINE_NODE_NOT_FOUND",
          `deduction_nodes 指向的大纲节点不存在或已软删: ${nodeId}`,
        );
      }
      if (node.type !== "chapter") {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          `deduction_nodes 须指向章节点（卷/场景不承载推演边界）: ${nodeId}`,
        );
      }
      if (!visible.has(nodeId)) {
        throw new HttpError(
          400,
          "OUTLINE_NODE_NOT_FOUND",
          `deduction_nodes 指向的大纲节点不可见（所属卷已软删）: ${nodeId}`,
        );
      }
    }
    const marked = new Set(deduction_nodes);
    normalizedDeductionNodes = visibleChapters.filter((id) => marked.has(id));
  }

  const next: ProjectFileConfig = {
    ...project.config,
    ...(name !== undefined ? { name } : {}),
    ...(language !== undefined ? { language } : {}),
    ...(current_position !== undefined ? { current_position } : {}),
    ...(backup_frequency_minutes !== undefined ? { backup_frequency_minutes } : {}),
    ...(normalizedDeductionNodes !== undefined ? { deduction_nodes: normalizedDeductionNodes } : {}),
    ...(premise !== undefined ? { premise } : {}),
    ...(story_concept !== undefined ? { story_concept } : {}),
    ...(logline !== undefined ? { logline } : {}),
    updated_at: nowIso(),
  };
  writeProjectFile(project.root, next);
  project.config = next;
  if (loglineChanged || premiseChanged) disposeProjectRuntime();

  return okParsed(c, projectConfigUpdateResSchema, { updated: true as const }, "project config");
});

projectRoutes.get("/agents", (c) => {
  const project = requireCurrentProject();
  const fileContent = readAgentsFile(project.root);
  const content = fileContent ?? "";
  const exists = fileContent !== null;
  const updatedAt = agentsFileMtimeIso(project.root);
  return okParsed(c, projectAgentsGetResSchema, { content, exists, updatedAt }, "GET /project/agents");
});

projectRoutes.put("/agents", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, projectAgentsPutReqSchema);
  writeAgentsFile(project.root, data.content);
  const updatedAt = agentsFileMtimeIso(project.root);
  return okParsed(
    c,
    projectAgentsPutResSchema,
    { saved: true as const, updatedAt: updatedAt ?? nowIso() },
    "PUT /project/agents",
  );
});

function promptsKindOf(project: ProjectContext): WorkspaceKind {
  return resolveWorkspaceKind(project.config.kind);
}

function promptsPayload(project: ProjectContext) {
  const kind = promptsKindOf(project);
  const state = readBookPrompts(project.root, kind);
  const legacy = readLegacyPrompts(kind);
  return {
    enabled: state.enabled,
    fileStatus: state.fileStatus,
    ...(state.error === undefined ? {} : { error: state.error }),
    maxChars: MAX_PROMPT_OVERRIDE_CHARS,
    keys: [...promptKeysFor(kind)],
    builtin: BUILTIN_PROMPTS,
    prompts: state.prompts,
    ...(Object.keys(legacy).length === 0 ? {} : { legacy: { prompts: legacy } }),
  };
}

projectRoutes.get("/prompts", (c) => {
  const project = requireCurrentProject();
  return okParsed(c, projectPromptsResSchema, promptsPayload(project), "GET /project/prompts");
});

projectRoutes.put("/prompts", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, projectPromptsPutReqSchema);
  if (hasActiveStream(project.root)) {
    throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再改提示词");
  }
  const kind = promptsKindOf(project);
  const allowed = promptKeysFor(kind) as readonly string[];
  const stray = Object.keys(data.prompts).filter((key) => !allowed.includes(key));
  if (stray.length > 0) {
    throw new HttpError(400, "VALIDATION_ERROR", `提示词「${stray.join(" / ")}」不属于该工作区，不能覆盖`);
  }
  try {
    writeBookPrompts(project.root, { enabled: data.enabled, prompts: data.prompts }, kind);
  } catch (err) {
    if (err instanceof RangeError) throw new HttpError(400, "VALIDATION_ERROR", err.message);
    throw err;
  }
  disposeProjectRuntime();
  return okParsed(c, projectPromptsResSchema, promptsPayload(project), "PUT /project/prompts");
});

projectRoutes.get("/backups", (c) => {
  const project = requireCurrentProject();
  return c.json(okShared<{ backups: BackupEntry[] }>({ backups: listBackups(project) }));
});

async function parseBackupBody(c: Context) {
  try {
    return await parseJsonBody(c, projectBackupReqSchema, { emptyAs: "object" });
  } catch (err) {
    if (err instanceof ZodError) {
      throw new HttpError(400, "VALIDATION_ERROR", `备份请求体非法: ${err.issues[0]?.message ?? "参数校验失败"}`);
    }
    throw err;
  }
}

projectRoutes.post("/backup", async (c) => {
  const project = requireCurrentProject();
  const data = await parseBackupBody(c);
  const backup = writeBackup(project, { name: data.name, kind: "manual" });
  void autoPushAfterManualBackup(project);
  return c.json(okShared<{ backup: BackupEntry }>({ backup }));
});

projectRoutes.post("/backup/rename", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, projectBackupRenameReqSchema);
  return c.json(okShared<{ backup: BackupEntry }>({ backup: renameBackup(project, data.fileName, data.name) }));
});

projectRoutes.post("/backup/restore", async (c) => {
  const project = requireCurrentProject();
  if (hasActiveStream(project.root)) {
    throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再恢复备份");
  }
  const raw = await c.req.json().catch(() => null);
  const fileName =
    typeof raw === "object" && raw !== null && typeof (raw as Record<string, unknown>).fileName === "string"
      ? ((raw as Record<string, unknown>).fileName as string)
      : null;
  if (fileName === null) {
    throw new HttpError(400, "VALIDATION_ERROR", "缺少文件名字段 fileName（备份文件名）");
  }
  try {
    const result = restoreBackup(project, fileName);
    disposeProjectRuntime();
    return okParsed(c, projectBackupRestoreResSchema, { restored: true as const, ...result }, "backup restore");
  } catch (err) {
    rethrowGuardingDanglingProject(err);
  }
});

function reopenDatabaseAt(project: ProjectContext, dir: string): void {
  try {
    project.db = openProjectDatabase(dir).db;
  } catch (err) {
    rethrowGuardingDanglingProject(err);
  }
}

projectRoutes.post("/rename", async (c) => {
  const project = requireCurrentProject();
  const root = requireProjectRoot();
  const raw = await c.req.json().catch(() => null);
  const name =
    typeof raw === "object" && raw !== null && typeof (raw as Record<string, unknown>).name === "string"
      ? ((raw as Record<string, unknown>).name as string).trim()
      : "";
  validateBookName(name);

  const kindDir = workspaceDirOf(root, project.config.kind);
  if (dirname(project.root) !== kindDir) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `仅支持重命名创作根工作区目录下的工作区: ${project.root}`,
    );
  }
  const oldDir = project.root;
  const targetDir = join(kindDir, name);
  if (targetDir === oldDir) {
    return okParsed(c, projectRenameResSchema, { renamed: true as const, path: oldDir, name }, "project rename");
  }
  if (existsSync(targetDir)) {
    throw new HttpError(409, "PROJECT_ALREADY_EXISTS", `同名工作区已存在: ${name}`);
  }

  const oldName = project.config.name;
  const written = { ...project.config, name, updated_at: nowIso() };
  writeProjectFile(oldDir, written);
  closeProject(project);
  try {
    renameSync(oldDir, targetDir);
  } catch (err) {
    writeProjectFile(oldDir, { ...written, name: oldName, updated_at: nowIso() });
    reopenDatabaseAt(project, oldDir);
    throw err;
  }
  reopenDatabaseAt(project, targetDir);

  project.root = targetDir;
  project.config = written;
  writeLastProject(root, targetDir);

  void renameCloudDir(project).catch((err: unknown) => {
    console.error("[cloud] 云端书目录改名失败（不阻塞本地改名，下次同步会按 id 重新定位）:", err);
  });

  return okParsed(c, projectRenameResSchema, { renamed: true as const, path: targetDir, name }, "project rename");
});

async function pushLatestBackupBeforeDelete(
  dir: string,
  config: ProjectFileConfig,
): Promise<{ fileName: string }> {
  const current = getCurrentProject();
  if (current !== null && current.root === dir) {
    const backup = writeBackup(current);
    await pushBackup(current, { fileName: backup.fileName });
    return { fileName: backup.fileName };
  }
  const db = openDatabase(join(dir, DATA_DB_FILE_NAME));
  try {
    const project: ProjectContext = { root: dir, config, db };
    const backup = writeBackup(project);
    await pushBackup(project, { fileName: backup.fileName });
    return { fileName: backup.fileName };
  } finally {
    closeDatabase(db);
  }
}

projectRoutes.post("/delete", async (c) => {
  const root = requireProjectRoot();
  const data = await parseJsonBody(c, projectDeleteReqSchema);
  const dir = resolveProjectDir(data.path);
  const config = readProjectFile(dir);
  if (config === null) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `目标目录不含 project.json，不是工作区: ${dir}`);
  }
  if (dirname(dir) !== workspaceDirOf(root, config.kind)) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `仅支持删除创作根工作区目录下的工作区: ${dir}`);
  }

  const stateBefore = readBookState(config.id);
  const webdav = readWebdavConfig();
  let pushed: { fileName: string } | undefined;
  if (webdav !== null && stateBefore !== null) {
    try {
      pushed = await pushLatestBackupBeforeDelete(dir, config);
    } catch (err) {
      if (data.force !== true) throw err;
      console.error(`[cloud] 删书前置推送失败，force 继续删除: ${dir}`, err);
    }
  }

  const current = getCurrentProject();
  if (current !== null && current.root === dir) {
    closeProject(current);
    setCurrentProject(null);
    clearLastProject(root);
  }
  rmSync(dir, { recursive: true, force: true });

  let remoteDeleted = false;
  let remoteError: { code: string; message: string } | undefined;
  if (data.delete_remote === true) {
    const dirName = readBookState(config.id)?.dirName ?? stateBefore?.dirName;
    if (webdav === null) {
      remoteError = { code: "CLOUD_NOT_CONFIGURED", message: "云盘未配置，云端备份未删除（本地已删除）" };
    } else if (dirName === undefined) {
      remoteError = {
        code: "CLOUD_FILE_NOT_FOUND",
        message: "该书没有云端目录记录（从未同步过），未删除云端内容（本地已删除）",
      };
    } else {
      try {
        await createWebdavClient(webdav).removeDir(dirName);
        deleteBookState(config.id);
        remoteDeleted = true;
      } catch (err) {
        remoteError = {
          code: err instanceof HttpError ? err.code : "INTERNAL_ERROR",
          message: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }

  return okParsed(c, projectDeleteResSchema, {
      deleted: true as const,
      path: dir,
      ...(pushed !== undefined ? { pushed } : {}),
      ...(remoteDeleted ? { remoteDeleted: true as const } : {}),
      ...(remoteError !== undefined ? { remoteError } : {}),
    }, "project delete");
});
