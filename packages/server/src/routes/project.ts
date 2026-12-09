// 项目路由（S1.2）：POST /create、POST /open、POST /close、GET/PUT /config、GET /export、
// GET /export-novel、POST /import、GET /backups + POST /backup + POST /backup/rename + POST /backup/restore
// （B2.2 + B2.6）
//
// 校验失败统一 400 INVALID_PROJECT_PATH（shared ErrorCode）。
// 备份管道/校验/恢复/重命名逻辑在 backup.ts（B2.2 提取：createBackupZip/validateBackupPackage/
// writeBackup/listBackups/restoreBackup/renameBackup——与自动定时器同模块）。
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { Hono, type Context } from "hono";
import { ZodError } from "zod";
import { strToU8, zipSync, type Zippable } from "fflate";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import type {
  OutlineFileTree,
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
  buildNovelDocxEntries,
  DOCX_MIME_TYPE,
  buildNovelChapterMarkdown,
  buildNovelExportEntries,
  buildNovelTxt,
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
import type { NovelTxtBlock } from "@whispering233/ai-editor-shared";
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
import { BUILTIN_PROMPTS } from "@whispering233/ai-editor-agent";
import { readBookPrompts, readLegacyPrompts, writeBookPrompts, promptKeysFor } from "../prompts-config.js";
import { disposeProjectRuntime, hasActiveStream } from "../chat-runtime.js";
import { assertBackupKindMatches, createBackupZip, listBackups, overwriteProjectFiles, renameBackup, restoreBackup, snapshotBookDir, validateBackupPackage, writeBackup, writeProjectFilesFromBackup } from "../backup.js";
import { parseJsonBody, parseQuery } from "../json-body.js";
import { HttpError, ok, okParsed } from "../middleware/error.js";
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

// 创作根语义（启动目录 = 书架，工作区 = <kind 目录>/<名字>/）与目录能力的**唯一来源 = `src/workspace.ts`**：
// `setProjectRoot` / `getProjectRoot` / `requireProjectRoot` + 列表 / 定位 / 去重名都在那里，
// 本文件只消费（`cloud.ts` 也从那里取，不再经过路由模块）。
/** 项目路由（挂载于 /api/v1/project，index.ts） */
export const projectRoutes = new Hono();

// POST /api/v1/project/create —— 创建新项目（初始化三文件）
projectRoutes.post("/create", async (c) => {
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR（含 fields）
  const data = await parseJsonBody(c, projectCreateReqSchema);
  const { path: rawPath, config } = data;

 // author_id（2026-10）：仅练习工作区可传，且必须是预置作家 id（**懒创建练习工作区**的唯一写入口）——
 // novel 传入 / 值不在预置清单 → 400 VALIDATION_ERROR（不静默丢弃：静默会让练习区缺作家关联）
  if (config?.author_id !== undefined) {
    if (resolveWorkspaceKind(config.kind) !== "practice") {
      throw new HttpError(400, "VALIDATION_ERROR", "author_id 仅练习工作区（kind = practice）可传");
    }
    if (resolveAuthor(config.author_id) === null) {
      throw new HttpError(400, "VALIDATION_ERROR", `未知的预置作家 id: ${config.author_id}`);
    }
  }

 // 路径校验：绝对路径 + 规范化 + 链接检查；create 允许目录尚不存在——先建目录再校验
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

 // create 语义：新建项目；目录已是项目（含 project.json）→ 409 拒绝（不幂等复用，与 open 区分）
  if (readProjectFile(dir) !== null) {
    throw new HttpError(409, "PROJECT_ALREADY_EXISTS", `目录已是项目（含 project.json），请用 open 打开: ${dir}`);
  }

 // 初始化三文件（project.json + data.db + outline.json，schema_version 同步写入）
 // initProject 内置：建目录（幂等）+ 三文件 + config 覆盖参数 + user_version=SCHEMA_VERSION
 // （S1.1 审核建议：避免 brand-new 库在 open 时触发无意义删库重建并留下空库 data.db.v0.bak）
  const project = initProject(dir, config);

 // create 不打开项目（不设 currentProject；open 才打开），创建的 db 连接即刻释放
  closeProject(project);

  return c.json(
    ok({
      id: project.config.id,
      path: dir,
      created: true as const,
    }),
  );
});

// POST /api/v1/project/open —— 打开已有项目（schema 版本检测 + 删库重建）
projectRoutes.post("/open", async (c) => {
  const data = await parseJsonBody(c, projectOpenReqSchema);
  const dir = resolveProjectDir(data.path); // 目录不存在 / 链接跳转 → 400

 // open 必须包含 project.json
  const config = readProjectFile(dir);
  if (config === null) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `目标目录不含 project.json，不是项目: ${dir}`);
  }

 // 打开顺序（oracle 审核建议 1）：**先开新项目成功后再关旧的**——
 // 若先 closeProject(prev) 再开新项目，openProjectDatabase 抛错时
 // currentProject 会悬挂指向连接已关闭的旧项目（后续请求 "connection not open" → 500）。
 // 失败语义：open 失败 = 操作未生效——当前项目保持原样（连接仍有效、单例不变）。
 // schema 版本检测：data.db user_version——
 // 旧版本（< 当前）→ 删库重建（备份 data.db.v{n}.bak + outline.json.v{n}.bak、重置
 // outline 空树、清空回收站）；**未来版本（> 当前）→ 拒绝打开 409
 // PROJECT_VERSION_NEWER**（提示升级程序；不触发任何重建/备份，数据原封不动——
 // 堵降级路径数据丢失）。SchemaVersionError 由 db 包
 // 抛出前已关闭本次打开的连接（无句柄泄漏）。
  try {
 // 打开管道（卡 2.8）：与开机路径 detectProject 共用 `openProjectDatabase`——
 // 版本对齐（迁移/重建/迁移前快照）与未来版本拒绝只有一处实现
    let activeDb: Db;
    let result: MigrationResult;
    try {
      ({ db: activeDb, result } = openProjectDatabase(dir));
    } catch (err) {
 // 未来版本拒绝（SchemaVersionError → 409 PROJECT_VERSION_NEWER，message 透传
 // 「请升级程序后打开」；连接已由 openProjectDatabase 关闭，此处仅做错误码映射）
      if (err instanceof SchemaVersionError) {
        throw new HttpError(409, "PROJECT_VERSION_NEWER", err.message);
      }
      throw err;
    }

 // 新项目就绪，切换单例：释放旧项目连接（重建分支已关闭旧连接，closeProject 幂等；
 // 匹配分支旧连接仍开，此处统一释放）
    const prev = getCurrentProject();
    if (prev !== null && prev.db !== activeDb) {
      closeProject(prev);
    }
    const project: ProjectContext = { root: dir, config, db: activeDb };
    setCurrentProject(project);
 // 记住本次打开（创作根 .ai-editor/config.json 的 lastProject）：下次启动自动打开这本书
 //（服务端启动恢复，见 index.ts startServer；写入失败静默——偏好丢失不影响 open）
    const lastRoot = getProjectRoot();
    if (lastRoot !== null) {
      writeLastProject(lastRoot, dir);
    }
 // S4.2 启动一致性校验：打开项目即以大纲节点软删为准补标 DB 关联记录
 //（先 DB 后 JSON 崩溃窗口的幽灵形态兜底，幂等；无软删节点不输出日志）
    logSoftDeleteReconcile(reconcileSoftDelete(project));

 // 响应：openResSchema 核心字段 + rebuilt 提示（端到端文档「向客户端提示已重建」；
 // rebuilt/fromVersion 为附加字段——shared 的 projectOpenResSchema 未含（shared 冻结约束），
 // 此处不经 schema parse 直接构造，避免 zod 默认 strip 掉附加字段；建议 2 记录在案，修订时收敛）
 // 有迁移路径的旧版本经前向迁移打开时附加 migrated:true（提示客户端已自动升级数据）
    return c.json(
      ok({
        id: config.id,
        name: config.name,
        language: config.language,
        config: mapProjectFileToConfig(config),
        ...(result.rebuilt ? { rebuilt: true, fromVersion: result.fromVersion } : {}),
        ...(result.migrated ? { migrated: true, fromVersion: result.fromVersion } : {}),
      }),
    );
  } catch (err) {
    // open 失败恢复（oracle 审核建议 1 兜底）：正常情况下当前项目连接未被触碰（见上注释）；
    // 连接若已悬挂（openProjectDatabase 失败路径提前关了），清空单例让后续请求走 409
    rethrowGuardingDanglingProject(err);
  }
});

// GET /api/v1/project/list —— 书架列表（S1.5）：扫描创作根各工作区目录下含 project.json 的工作区
projectRoutes.get("/list", (c) => {
  const root = requireProjectRoot();
 // 目录不存在 → 该类型暂无工作区（不报错——新建创作根首次启动的正常状态）
  const scanned = WORKSPACE_KINDS.map((kind) => listWorkspaceDir(kind, root));
  const books = scanned
    .flatMap((result) => result.books)
 // 倒序：最近更新在前（ISO 8601 字符串字典序 = 时间序）——跨两个目录统一排序
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const unreadable = scanned.flatMap((result) => result.unreadable);
  return listResponse(c, { rootPath: root, books, unreadable });
});

/** list 响应统一出口：经 projectListResSchema 自检（自检实现见 middleware/error.ts 的 okParsed） */
function listResponse(
  c: Context,
  result: { rootPath: string; books: ProjectListBook[]; unreadable: ProjectListUnreadable[] },
) {
  return okParsed(c, projectListResSchema, result, "list");
}

// POST /api/v1/project/close —— 关闭当前项目（释放数据库连接）
projectRoutes.post("/close", (c) => {
  const project = getCurrentProject();
  if (project !== null) {
 // 自动推送（卡 7）：「工作段结束」语义——变更判定 = 创作数据（三文件 + `AGENTS.md`；`sessions/` 不参与），不受 2h 节流。
 // **fire-and-forget**（不 await）：网络差时一次 push 可能数秒，不能拖住关闭；失败只记
 // lastAutoPushError + 日志（响应语义与无云盘时完全一致）。推送只读 .backups/ 与 cloud.json，
 // 不碰 data.db 连接，故先启动再关连接安全
    void autoPushOnClose(project);
    closeProject(project);
    setCurrentProject(null);
  }
 // 无当前项目时幂等返回 saved:true（close 语义是「确保已关闭」，非报错）
  return c.json(ok({ saved: true as const }));
});

// GET /api/v1/project/export —— 导出当前项目三文件 + 可选项目规则为 zip
//
// 响应：application/zip **二进制**（通用约定显式例外，见 shared
// types/api.ts PROJECT_EXPORT_FILE_NAMES 注释）；Content-Disposition attachment，
// 文件名 <书名>.zip（RFC 5987 filename* UTF-8 编码，中文书名安全）。
// 流程：requireCurrentProject（无项目 → 409，与 /config 一致）→ 三文件存在性防御
// （缺失任一 → 500：打开的项目三文件必然齐全，缺失即损坏，不导出半成品包）→
// createBackupZip（B2.2 提取：wal_checkpoint 合并 WAL + zipSync 打包——与自动备份
// 同款管道，条目名保持数据文件原名，import/restore 侧按固定名校验；包内条目 = 三文件
// + **可选** AGENTS.md（项目规则，存在才含））。
// key 存用户级配置，天然不入包。
projectRoutes.get("/export", (c) => {
  const project = requireCurrentProject();
  const dir = project.root;

 // 三文件缺失任一 → 500（数据完整性推断：打开的项目三文件必然齐全，缺失即损坏）
  for (const f of [PROJECT_FILE_NAME, OUTLINE_FILE_NAME, DATA_DB_FILE_NAME]) {
    if (!existsSync(join(dir, f))) {
      throw new HttpError(500, "INTERNAL_ERROR", `项目数据文件缺失，无法导出: ${f}`);
    }
  }

 // 备份管道复用（B2.2 提取）：WAL checkpoint + fflate zipSync（键序稳定）
  const zipData = createBackupZip(project);

  // Content-Disposition：ASCII fallback + RFC 5987 filename*（中文/空格书名编码安全）
  const fileName = `${project.config.name}.zip`;
  c.header("Content-Type", "application/zip");
  c.header("Content-Disposition", attachmentDisposition(fileName, "book.zip"));
  return c.body(zipData);
});

// GET /api/v1/project/export-novel —— 导出当前项目正文为 markdown 小说文档 zip
//
// 契约：`docs/api/10-api-project.md` §GET /api/v1/project/export-novel。编号 / 命名 / 章正文组装
// **一律走 shared 纯函数**（`numberVisibleOutline` / `buildNovelExportEntries` /
// `buildNovelChapterMarkdown` / `novelExportZipFileName`）——服务端不复刻任何规则。
// 流程：requireCurrentProject（无项目 → 409，与 /config 一致）→ 读 outline.json 派生展示编号 →
// 无可见章 → 400（不产空包）→ 一次 IN 查询取 `content_text` 投影（不读块 JSON）→ zipSync。
// 条目顺序 = 大纲树序阅读序（shared 按 `readOutlineFile` 结果遍历，服务端不重排）。
// 只读项目数据（outline.json 派生编号 + data.db 取 content_text）：**不做 wal_checkpoint**、不写项目目录任何文件（投影已在库内，无需合并 WAL）。
projectRoutes.get("/export-novel", (c) => {
  const project = requireCurrentProject();
 // 仅小说工作区（同组的 /export 对两种 kind 都放行，因此不能整组挂 → handler 内断言）
  assertWorkspaceKind(project, "novel");
  const outline = readOutlineFile(project.root);
  const numbering = numberVisibleOutline(outline);
  if (numbering.chapters.length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "本书还没有章节");
  }
  // 章区间（2026-12）：过滤只在取数层，编号仍取全书 `numbering`
  const keep = resolveExportRange(numbering, parseQuery(c, projectExportNovelRangeQuerySchema));
  const texts = getDocumentTexts(
    project.db,
    "chapter",
    numbering.chapters.map((chapter) => chapter.chapterId),
  );
  const zipEntries: Record<string, Uint8Array> = {};
  for (const entry of buildNovelExportEntries(project.config.name, numbering, outline, keep)) {
    zipEntries[entry.path] =
      entry.kind === "dir"
        ? new Uint8Array(0) // 无可见章的卷：显式空目录条目（条目名隐含目录）
        : strToU8(
            buildNovelChapterMarkdown(
              entry.chapterLabel,
              entry.chapterTitle,
              texts.get(entry.chapterId) ?? "",
            ),
          );
  }
  const zipData = zipSync(zipEntries, { level: 6 });
  // Content-Disposition：ASCII fallback + RFC 5987 filename*（中文/空格书名编码安全，同 /export）
  const fileName = novelExportZipFileName(project.config.name);
  c.header("Content-Type", "application/zip");
  c.header("Content-Disposition", attachmentDisposition(fileName, "book.zip"));
  return c.body(zipData);
});

/**
 * TXT 标题行：`第N卷 卷名` / `第M章 章名`。名字 trim 后为空 → **只留标签**（不写「未命名」）；
 * **标题用原始名（不 sanitize）**——sanitize 只用于文件名，不复用 md zip 的 `labeledSegment`。
 */
function txtHeading(label: string, title: string): string {
  const trimmed = title.trim();
  return trimmed === "" ? label : `${label} ${trimmed}`;
}

// GET /api/v1/project/export-novel-txt —— 导出当前项目正文为单个纯文本（`.txt`）
//
// 契约：`docs/api/10-api-project.md` §GET /api/v1/project/export-novel-txt。排版 / 换行归一 /
// 文件名**一律走 shared 纯函数**（`buildNovelTxt` / `novelTxtFileName`）——服务端只做三件事：
// 派生阅读序（`numberVisibleOutline`）、批量取 `content_text` 投影、拼卷 / 章标题。
// 流程：requireCurrentProject（无项目 → 409）→ 仅小说工作区（同组 /export 对两种 kind 都放行，
// 不能整组挂）→ 校验 `layout` → 无可见章 400（不产空文件）→ 一次 IN 查询取正文投影 → 组装块。
// 只读项目数据（outline.json 派生编号 + data.db 取 content_text）：**不做 wal_checkpoint**、不写项目目录任何文件（同 /export-novel）。
projectRoutes.get("/export-novel-txt", (c) => {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "novel");
  const query = parseQuery(c, projectExportNovelTxtQuerySchema);
  const layout = query.layout ?? "preserve";
  const numbering = numberVisibleOutline(readOutlineFile(project.root));
  if (numbering.chapters.length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "本书还没有章节");
  }
  const texts = getDocumentTexts(
    project.db,
    "chapter",
    numbering.chapters.map((chapter) => chapter.chapterId),
  );
  const blocks: NovelTxtBlock[] = [];
  const emittedVolumes = new Set<string>();
  // 章区间：跳过区间外的章；卷标题只在遍历到该卷**区间内**第一章时产出（空卷自然不出现）
  const keep = resolveExportRange(numbering, parseQuery(c, projectExportNovelTxtQuerySchema));
  // 顺序 = `numbering.chapters` 的阅读序（含存量直挂 root 的章）：卷标题只在遍历到该卷的第一章时
  // 产出 ⇒ **无可见章的卷不输出卷标题**；直挂 root 的章（volumeId = ""）没有卷标题。
  for (const chapter of numbering.chapters) {
    if (keep !== undefined && !keep.has(chapter.chapterId)) continue;
    if (chapter.volumeId !== "" && !emittedVolumes.has(chapter.volumeId)) {
      emittedVolumes.add(chapter.volumeId);
      blocks.push({ kind: "volume", label: txtHeading(chapter.volumeLabel, chapter.volumeTitle) });
    }
    blocks.push({
      kind: "chapter",
      label: txtHeading(chapter.chapterLabel, chapter.chapterTitle),
      text: texts.get(chapter.chapterId) ?? "",
    });
  }
  // Content-Disposition：ASCII fallback + RFC 5987 filename*（同 /export、/export-novel）
  const fileName = novelTxtFileName(project.config.name, layout);
  c.header("Content-Type", "text/plain; charset=utf-8");
  c.header("Content-Disposition", attachmentDisposition(fileName, "book.txt"));
  return c.body(buildNovelTxt(blocks, layout));
});

/**
 * 章区间解析（四条正文出口共用）：失败一律 400，文案按原因区分（id 不可见 / 倒序 / 空区间）。
 * 语义单源 = shared `resolveNovelRange`（按**全书可见章序**切片，编号不重编）。
 */
function resolveExportRange(
  numbering: VisibleOutlineNumbering,
  query: { from_chapter_id?: string; to_chapter_id?: string },
): ReadonlySet<string> | undefined {
  // 未指定范围 ⇒ **不传集合**（而不是传全集）：md / EPUB 的「空卷出空目录条目」只在全书模式生效，
  // 传全集会把全书模式也当成范围模式（空卷目录被静默吞掉）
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

/**
 * DOCX 块序列：按**大纲树先序**（含空卷）组装，不复用 TXT 的「按章遍历、跳过空卷」循环。
 * 卷块 + 卷内章块（第一章标 `firstOfVolume`，用于「与卷标题同页」）；直挂 root 的章不标记。
 */
function buildNovelDocxBlocks(
  outline: OutlineFileTree,
  numbering: VisibleOutlineNumbering,
  texts: ReadonlyMap<string, string>,
  keep?: ReadonlySet<string>,
): NovelTxtBlock[] {
  const volumes = new Map(numbering.volumes.map((volume) => [volume.volumeId, volume]));
  const chapters = new Map(numbering.chapters.map((chapter) => [chapter.chapterId, chapter]));
  const chaptersOfVolume = new Map<string, typeof numbering.chapters>();
  for (const chapter of numbering.chapters) {
    if (chapter.volumeId === "") continue;
    const list = chaptersOfVolume.get(chapter.volumeId);
    if (list === undefined) chaptersOfVolume.set(chapter.volumeId, [chapter]);
    else list.push(chapter);
  }
  const blocks: NovelTxtBlock[] = [];
  for (const node of outline.children ?? []) {
    if (!isVisibleNode(node)) continue;
    if (node.type === "chapter") {
      const chapter = chapters.get(node.id);
      if (chapter !== undefined && (keep === undefined || keep.has(chapter.chapterId))) {
        blocks.push({
          kind: "chapter",
          label: txtHeading(chapter.chapterLabel, chapter.chapterTitle),
          text: texts.get(chapter.chapterId) ?? "",
        });
      }
      continue;
    }
    if (node.type !== "volume") continue;
    const volume = volumes.get(node.id);
    if (volume === undefined) continue;
    const allVolumeChapters = chaptersOfVolume.get(volume.volumeId) ?? [];
    const volumeChapters =
      keep === undefined ? allVolumeChapters : allVolumeChapters.filter((chapter) => keep.has(chapter.chapterId));
    // 带区间时：卷内一章都没命中 ⇒ 连卷标题一起省略（契约要求）
    if (keep !== undefined && volumeChapters.length === 0) continue;
    blocks.push({ kind: "volume", label: txtHeading(volume.volumeLabel, volume.volumeTitle) });
    volumeChapters.forEach((chapter, index) => {
      blocks.push({
        kind: "chapter",
        label: txtHeading(chapter.chapterLabel, chapter.chapterTitle),
        text: texts.get(chapter.chapterId) ?? "",
        ...(index === 0 ? { firstOfVolume: true } : {}),
      });
    });
  }
  return blocks;
}

// GET /api/v1/project/export-novel-docx —— 导出当前项目正文为 Word（.docx）
//
// 契约：`docs/api/10-api-project.md` §GET /api/v1/project/export-novel-docx；包结构 / 排版见
// `docs/design/110-docx-export.md`。条目组装**一律走 shared**（`buildNovelDocxEntries`）——服务端只做：
// 按大纲树先序组装 `NovelTxtBlock`（空卷也出卷标题；卷内第一章标 `firstOfVolume`）、批量取
// `content_text`、`fflate` 打包。只读项目数据：不做 wal_checkpoint、不写项目目录任何文件。
projectRoutes.get("/export-novel-docx", (c) => {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "novel");
  const outline = readOutlineFile(project.root);
  const numbering = numberVisibleOutline(outline);
  if (numbering.chapters.length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "本书还没有章节");
  }
  const keep = resolveExportRange(numbering, parseQuery(c, projectExportNovelRangeQuerySchema));
  const texts = getDocumentTexts(
    project.db,
    "chapter",
    numbering.chapters.map((chapter) => chapter.chapterId),
  );
  const zipEntries: Zippable = {};
  for (const entry of buildNovelDocxEntries(
    project.config.name,
    buildNovelDocxBlocks(outline, numbering, texts, keep),
    project.config.updated_at,
  )) {
    zipEntries[entry.path] = strToU8(entry.content);
  }
  const zipData = zipSync(zipEntries, { level: 6 });
  const fileName = novelDocxFileName(project.config.name);
  c.header("Content-Type", DOCX_MIME_TYPE);
  c.header(
    "Content-Disposition",
    attachmentDisposition(fileName, "book.docx"),
  );
  return c.body(zipData);
});

// ============ 导入与备份管理（B2.2） ============
// GET /api/v1/project/export-novel-epub —— 导出当前项目正文为 EPUB 3 电子书
//
// 契约：`docs/api/10-api-project.md` §GET /api/v1/project/export-novel-epub；包结构 / 边界见
// `docs/design/100-epub-export.md`。条目组装**一律走 shared**（`buildEpubEntries`）——服务端只做：
// 派生编号（`numberVisibleOutline`）、批量取 `content_text` 投影、按条目标记打包（`mimetype`
// 必须 **stored（level 0）且第一项**，OCF 硬要求）。只读项目数据：不做 wal_checkpoint、
// 不写项目目录任何文件（同 /export-novel）。
projectRoutes.get("/export-novel-epub", (c) => {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "novel");
  const outline = readOutlineFile(project.root);
  const numbering = numberVisibleOutline(outline);
  if (numbering.chapters.length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "本书还没有章节");
  }
  const texts = getDocumentTexts(
    project.db,
    "chapter",
    numbering.chapters.map((chapter) => chapter.chapterId),
  );
  const zipEntries: Zippable = {};
  const keep = resolveExportRange(numbering, parseQuery(c, projectExportNovelRangeQuerySchema));
  for (const entry of buildEpubEntries({
    bookName: project.config.name,
    projectId: project.config.id,
    language: project.config.language,
    updatedAt: project.config.updated_at,
    numbering,
    outline,
    chapterTexts: texts,
    keepChapterIds: keep,
  })) {
    zipEntries[entry.path] =
      entry.store === true ? [strToU8(entry.content), { level: 0 }] : strToU8(entry.content);
  }
  const zipData = zipSync(zipEntries, { level: 6 });
  // Content-Disposition：ASCII fallback + RFC 5987 filename*（同 /export、/export-novel）
  const fileName = novelEpubFileName(project.config.name);
  c.header("Content-Type", "application/epub+zip");
  c.header(
    "Content-Disposition",
    attachmentDisposition(fileName, "book.epub"),
  );
  return c.body(zipData);
});

// ============ 导入与备份管理（B2.2） ============

/** 上传大小上限（50MB；ora-4 复核保留——zip 含 data.db，正常项目远小于此） */
export const MAX_IMPORT_SIZE = 50 * 1024 * 1024;

/** 书名为空/非法时的兜底名（后续会被 uniqueBookDir 去重成「导入的书籍 (2)」等） */
const FALLBACK_IMPORT_NAME = "导入的书籍";

/** 书名校验（与 client `lib/book-name.ts` 同规则）：禁路径分隔符/纯点/控制字符 */
function validateBookName(name: string): void {
  if (!name) {
    throw new HttpError(400, "VALIDATION_ERROR", "缺少书名字段 name");
  }
 // 与 client 同规则（lib/book-name.ts）："/"、"\"、纯点（. / ..）、控制字符一律拒绝——
 // name 直接拼 books/<name>/ 目录名，否则可逃出 books/（防越权精神）
  if (!isBookNameValid(name)) {
    throw new HttpError(400, "VALIDATION_ERROR", "书名不能包含 /、\\ 或为 . / ..");
  }
}

// 注：zip 解压（unzipWithBudget，含 zip 炸弹预算）、条目白名单、三文件顶层与
// data.db user_version 三态校验已在 backup.ts 提取为 validateBackupPackage（restore 与
// import 共用，import 校验顺序 3-7 语义）；本文件只保留 import 专属的分流与搬入逻辑。

// POST /api/v1/project/import —— 导入备份 zip 为新工作区
//
// 流程（全部校验通过才搬入，校验失败不触碰任何工作区目录）：
// content-length 预检（>50MB 快速拒绝，防超大请求先缓冲）→ multipart 解析
// （file=zip + name=书名）→ 书名校验（防路径逃逸）→ file.size 上限复核 →
// fflate Unzip 流式解压（**解压总字节预算 200MB**——zip 炸弹防御；未知条目仅记名
// 不解压；失败 400「不是有效的项目备份包」）→ **条目白名单**（只接受
// PROJECT_EXPORT_FILE_NAMES 三文件名 + 可选 AGENTS.md，非白名单条目即损坏/恶意包，严格拒绝——
// 逐名比对天然防 zip 路径穿越）→ 三文件齐全 → project.json/outline.json 顶层
// → data.db 校验（**大小 > 0 → 打开成功 → user_version === SCHEMA_VERSION**；
// 0 字节/非 SQLite → 400 坏包；版本不匹配 409 SCHEMA_VERSION_MISMATCH 按相对版本
// 分流文案，拒绝导入不静默重建——与 open 的删库重建语义刻意区分）→ **分流**：
// id 命中已有工作区 → 覆盖恢复（写盘前先 `assertBackupKindMatches`：包内 kind ≠ 目标工作区
// kind → 400 `KIND_MISMATCH` 且不写任何文件；通过后走 restore 同款管道），id 不命中 → 目标
// `<kind 目录>/<name>/`（kind 取自包内 project.json，缺 kind → novel）同名不再 409，
// 目录自动去重 → mkdir + copy 原子搬入（任一失败清理半成品目录）→ 不打开
// （与 create 一致，前端刷新书架）。
// 校验在 mkdtemp 临时目录完成（finally 清理）；目标目录由服务端拼 `<kind 目录>/<name>/`，
// 客户端不可指定路径（防越权）。
projectRoutes.post("/import", async (c) => {
  const root = requireProjectRoot();

 // 0. 上传大小预检（ora-4：parseBody 缓冲前先查 content-length，快速拒绝超大请求，
 // 避免先把几十上百 MB 读进内存；与 file.size 检查双保险——content-length 可缺失/不可信）
  const contentLength = Number(c.req.header("content-length") ?? "0");
  if (contentLength > MAX_IMPORT_SIZE) {
    throw new HttpError(400, "VALIDATION_ERROR", `备份包超过大小上限（${MAX_IMPORT_SIZE / 1024 / 1024}MB）`);
  }

 // 1. multipart 解析（Hono 4 c.req.parseBody；非 multipart body → 解析失败 → 400）
 // 书名为**可选**：留空 = 用备份内的书名（备份是权威——备份文件名是
 // `<时间戳>-<自动|手动>-<设备>[-<标签>][-人物N-设定N-章N].zip`，拿它当书名是错的）
  const body = await c.req.parseBody().catch(() => null);
  const requestedName = typeof body?.name === "string" ? body.name.trim() : "";
  const file = body?.file;
  if (!(file instanceof File)) {
    throw new HttpError(400, "VALIDATION_ERROR", "缺少文件字段 file（zip 备份包）");
  }
  if (file.size > MAX_IMPORT_SIZE) {
    throw new HttpError(400, "VALIDATION_ERROR", `备份包超过大小上限（${MAX_IMPORT_SIZE / 1024 / 1024}MB）`);
  }

 // 2-4. 备份包校验（validateBackupPackage，backup.ts 提取——restore 与 import 共用）：
 // zip 解析（流式 + 200MB 预算，zip 炸弹防御）→ 条目白名单（防 zip 路径穿越）→
 // 三文件齐全 → 临时目录顶层（project.json/outline.json）→ data.db user_version
 // 三态分流（拒绝不静默重建）。通过返回内存 entries 与 project_id；
 // 失败抛 HttpError（400 坏包 / 409 SCHEMA_VERSION_MISMATCH），未触碰任何目标数据。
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

 // 最终书名：用户显式填写优先（非法 → 400，与原语义一致）；留空 → 用备份内的
 // （备份名可能为空串或非法字符——isValidProjectFile 只校验类型，故需兜底）
  let name: string;
  if (requestedName !== "") {
    validateBookName(requestedName);
    name = requestedName;
  } else {
    const backed = projectName.trim();
    name = isBookNameValid(backed) ? backed : FALLBACK_IMPORT_NAME;
  }

 // 5. 分流（import 节）：id 匹配书架已有项目 → 覆盖恢复；
 // 不匹配 → 导入为新书（同名不再 409，目录自动去重）
  const matched = findBookDirById(root, projectId);
  if (matched !== null) {
    const matchedDir = matched.dir;
 // —— 覆盖恢复（restore 同款管道）——
 // 覆盖目标按 id 定位目录（不是按 name，请求体 name 在覆盖场景不生效）；
 // 覆盖时 project.json 内 name 与 kind **都归一到目标目录**（目录是事实：
 // name → 「目录名 = 书名」不变式（修正 f4424b7）；kind → 目标目录所属工作区目录，
 // 不会产出「目录与 kind 不符」的工作区（该类包已在下面被校验拒掉）；数据随备份替换。
    const dirKind = matched.kind;
 // 工作区类型校验（覆盖类写包入口，2026-10 裁定 d）：包内 kind（缺失/未知 → novel，
 // validateBackupPackage 已 shared 兜底）≠ 目标工作区 kind（目录推出）→ 400 KIND_MISMATCH，
 // **不写任何文件**（含覆盖前快照）；相等则照旧覆盖（kind 归一为目标目录侧）。
    assertBackupKindMatches(packageKind, dirKind);
    const cur = getCurrentProject();
    const overwritesCurrent = cur !== null && cur.root === matchedDir;
    // 在途对话 → 409：覆盖当前书会释放运行时（中止在途流），先拦一次
    if (overwritesCurrent && hasActiveStream(cur.root)) {
      throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再导入覆盖");
    }
    if (overwritesCurrent) {
 // 目标是当前打开的书：复用现有连接快照 + 覆盖管道（重连 data.db + 定时器重启）
      try {
        const snapshot = writeBackup(cur); // 覆盖前自动快照（后悔药）
        overwriteProjectFiles(cur, entries, {
          name: basename(matchedDir),
          kind: dirKind,
          snapshotFileName: snapshot.fileName,
        });
        // 覆盖成功后释放运行时：否则复用中的旧提示词 / 旧项目规则会继续生效（20-context.md §1.1）
        disposeProjectRuntime();
      } catch (err) {
        // P1-2：覆盖失败——overwriteProjectFiles 已尝试恢复连接；重连失败时连接悬挂，
        // 清空单例（与 open 路由同款防御），后续请求 409 而非 500
        rethrowGuardingDanglingProject(err);
      }
    } else {
 // 目标是书架其他书（未打开）：无连接，临时连接快照 + 文件层替换
      const snapshot = snapshotBookDir(matchedDir); // 覆盖前自动快照
      writeProjectFilesFromBackup(matchedDir, entries, {
        keepId: projectId,
        name: basename(matchedDir),
        kind: dirKind,
        snapshotFileName: snapshot.fileName,
      });
    }
    return c.json(ok({ imported: true as const, id: projectId, path: matchedDir, name: basename(matchedDir), mode: "restored" as const }));
  }

  // —— 导入为新工作区 ——
 // 目标目录 `<kind 目录>/<name>/`（kind 取自**包内 project.json**，备份是权威）冲突 →
 // 自动去重 `<kind 目录>/<名字> (N)/`（N 最小正整数，从 2 起）；project.json 内部 name
 // 同步为去重名（维持「目录名 = 名字」不变式）
  const bookDir = uniqueBookDir(root, name, packageKind);
  try {
    mkdirSync(bookDir, { recursive: true });
 // zip id 沿用（keepId 不传）；name 归一为最终目录名
    writeProjectFilesFromBackup(bookDir, entries, { name: basename(bookDir) });
  } catch (err) {
    rmSync(bookDir, { recursive: true, force: true }); // 不留下残缺书
    throw err; // → errorHandler 500 INTERNAL_ERROR
  }

  return c.json(ok({ imported: true as const, id: projectId, path: bookDir, name: basename(bookDir), mode: "new" as const }));
});

// GET /api/v1/project/config —— 获取当前项目配置
projectRoutes.get("/config", (c) => {
  const project = requireCurrentProject(); // 无当前项目 → 409 NO_PROJECT_OPEN
 // 读内存 config（open 时载入、PUT 同步更新；单进程下与盘一致）
  return c.json(ok(mapProjectFileToConfig(project.config)));
});

// PUT /api/v1/project/config —— 更新当前项目配置
// 注：`prompt` 已移除——strict schema 不接受该字段（传入 → 400 VALIDATION_ERROR）；
// 项目规则改由 PUT /api/v1/project/agents 写入 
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

 // 工作区类型约束（卡 3）：`current_position` / `deduction_nodes` / 三个故事字段是**小说工作区**语义 ——
 // 练习工作区上出现即 400 KIND_MISMATCH；`null` / `[]` / `""` 同样算「出现」（全量替换语义的显式写，不是「不动」）。
 // name / language / backup_frequency_minutes 对所有工作区通用，照常放行。
  if (
    current_position !== undefined ||
    deduction_nodes !== undefined ||
    premise !== undefined ||
    story_concept !== undefined ||
    logline !== undefined
  ) {
    assertWorkspaceKind(project, "novel");
  }

 // 「进系统提示」的两个字段（logline / premise）一旦**值发生变化**，前缀就变了 ⇒ 释放运行时重建。
 // 与 prompts 覆盖同一条纪律：有在途对话时**直接 409**，不许静默中止一轮回复（释放运行时内部会 abort 在途流）。
 // **值未变化的显式写不触发这两件事**（前端全量提交时传回旧值不该把对话打掉）；`story_concept` 不进提示，永不触发。
  const loglineChanged = logline !== undefined && logline !== (project.config.logline ?? "");
  const premiseChanged = premise !== undefined && premise !== (project.config.premise ?? "");
  if ((loglineChanged || premiseChanged) && hasActiveStream(project.root)) {
    throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再改书级故事字段");
  }

 // current_position 校验：须指向存在的**非软删**大纲节点；
 // 400 + OUTLINE_NODE_NOT_FOUND（参数语义错误用 400，非资源访问 404）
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
 // 章级收窄（卡片 1.1）：「当前位置」表达写作进度，只承载在章上——卷太粗、
 // 场景太碎；非章 → 400 VALIDATION_ERROR（收窄仅限写入侧，读侧不校验存量值）
    if (node.type !== "chapter") {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        `current_position 须指向章节点（卷/场景不承载写作进度）: ${current_position}`,
      );
    }
  }

 // deduction_nodes 校验（同 current_position 口径）：逐 id 须存在 + 未软删 + 是 **章**，且落在**可见章序**内；
 // 不存在 / 不可见（自身软删，或所属卷被软删 ⇒ 整棵子树软删）→ 400 OUTLINE_NODE_NOT_FOUND；
 // 非章（卷/场景）→ 400 VALIDATION_ERROR
  let normalizedDeductionNodes: string[] | undefined;
  if (deduction_nodes !== undefined) {
    const tree = readOutlineFile(project.root);
    const visibleChapters = orderVisibleChapters(tree); // 唯一编号口径（shared）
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
 // 章但不可见（所属卷被软删 ⇒ 整棵子树软删）：同样视为已失效
      if (!visible.has(nodeId)) {
        throw new HttpError(
          400,
          "OUTLINE_NODE_NOT_FOUND",
          `deduction_nodes 指向的大纲节点不可见（所属卷已软删）: ${nodeId}`,
        );
      }
    }
 // 归一：去重 + 按可见章先序（库里不表达标记先后）——可见章序上过滤，天然去重且保序
    const marked = new Set(deduction_nodes);
    normalizedDeductionNodes = visibleChapters.filter((id) => marked.has(id));
  }

 // 合并更新 + 刷新 updated_at（时间 ISO 8601 应用层写入），写盘并同步内存
 // backup_frequency_minutes 写侧「只写显式」：未在 patch 中出现不写盘——
 // 旧项目文件缺字段时不因无关更新被补写成缺省值（读侧兜底 10 不落盘，避免污染旧数据）；
 // 显式 null = 关闭（写入 null）；枚举值原样写入
  const next: ProjectFileConfig = {
    ...project.config,
    ...(name !== undefined ? { name } : {}),
    ...(language !== undefined ? { language } : {}),
    ...(current_position !== undefined ? { current_position } : {}),
    ...(backup_frequency_minutes !== undefined ? { backup_frequency_minutes } : {}),
    ...(normalizedDeductionNodes !== undefined ? { deduction_nodes: normalizedDeductionNodes } : {}),
    // 书级故事字段（空串 = 清空；**零覆盖也保留空串**——它们不是「可选文件」，删键会让读侧兜底与写侧不一致）
    ...(premise !== undefined ? { premise } : {}),
    ...(story_concept !== undefined ? { story_concept } : {}),
    ...(logline !== undefined ? { logline } : {}),
    updated_at: nowIso(),
  };
  writeProjectFile(project.root, next);
  project.config = next;
  // logline / premise 进系统提示（内核提示词之后的固定段）：**值变了**就必须释放运行时，否则复用中的旧前缀会继续生效
  //（与 prompts 覆盖同一条纪律：前缀变了就得重建，见 docs/design/20-context.md §1.1）
  if (loglineChanged || premiseChanged) disposeProjectRuntime();

  return c.json(ok({ updated: true as const }));
});

// GET /api/v1/project/agents —— 读取项目规则文件 （项目规则唯一事实源）
//
// 语义：
// - 无当前项目 → 409 NO_PROJECT_OPEN（与 /config 一致）
// - **文件不存在不报错**：是可选文件（新项目/未迁移项目可能没有），返回
// exists:false + 空串，前端据此展示空编辑区
// - updatedAt = 文件系统 mtime（ISO 8601）——外部修改检测依据
// - 读取为**每次实时读文件**（不缓存）——外部编辑立即可见
projectRoutes.get("/agents", (c) => {
  const project = requireCurrentProject();
 // 实时读文件（不缓存）——外部编辑立即可见；readAgentsFile 返回 null = 文件不存在
  const fileContent = readAgentsFile(project.root);
  const content = fileContent ?? "";
  const exists = fileContent !== null; // 空文件（清空规则后保留）exists 仍为 true
  const updatedAt = agentsFileMtimeIso(project.root);
  return okParsed(c, projectAgentsGetResSchema, { content, exists, updatedAt }, "GET /project/agents");
});

// PUT /api/v1/project/agents —— 写入项目规则文件 （设置页直接编辑文件内容）
//
// 语义：
// - 无当前项目 → 409 NO_PROJECT_OPEN
// - **整体替换**（非追加）：content 为规则文件的完整内容；空串 = 清空规则（保留空文件不删除）
// - 文件不存在时自动创建；写入走**原子写**（临时文件 + fsync + rename，同款）
// - 写入后返回新 mtime，前端更新本地比对基线（外部修改检测用）
// - 写入失败 → 500 INTERNAL_ERROR（errorHandler 兜底）
projectRoutes.put("/agents", async (c) => {
  const project = requireCurrentProject();
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR（含 fields）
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

// ============ 内核提示词覆盖（书级 `prompts.json`，2026-12） ============
//
// 契约：`docs/api/10-api-project.md`（GET/PUT /project/prompts）、`docs/design/20-context.md` §1.1。
// 与 `AGENTS.md` 同款的可选项目文件：存在才进包、恢复严格镜像、进变更判定。

/** 工作区类型（读侧兜底单源）——`kind` 决定本书适用的提示词键集 */
function promptsKindOf(project: ProjectContext): WorkspaceKind {
  return resolveWorkspaceKind(project.config.kind);
}

/**
 * `GET/PUT /project/prompts` 响应载荷（两处同形：写后回读，前端据此更新来源徽标）。
 * `builtin` 只能由服务端下发（客户端拿不到 agent 包）；`maxChars` 与 zod 校验同值；
 * `keys` = 本书适用键（shared `PROMPT_KEYS_BY_KIND`，客户端据此渲染分段控件）。
 */
function promptsPayload(project: ProjectContext) {
  const kind = promptsKindOf(project);
  const state = readBookPrompts(project.root, kind);
  // 旧本机配置（已退役）只作一次性导入来源：有可导入内容才下发（只读、不生效、不搬 enabled）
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

// GET /api/v1/project/prompts —— 本书的内核提示词覆盖状态
// 无当前项目 → 409 NO_PROJECT_OPEN（提示词属于书，没书就没有可编辑对象）
projectRoutes.get("/prompts", (c) => {
  const project = requireCurrentProject();
  return okParsed(c, projectPromptsResSchema, promptsPayload(project), "GET /project/prompts");
});

// PUT /api/v1/project/prompts —— 整份写入本书覆盖文件并立即生效（下一轮装配重读）
projectRoutes.put("/prompts", async (c) => {
  const project = requireCurrentProject();
  // 空 body / 非法 JSON / 未知键 / 超限 → 400 VALIDATION_ERROR（zod 在解析层拦）
  const data = await parseJsonBody(c, projectPromptsPutReqSchema);
  if (hasActiveStream(project.root)) {
    throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再改提示词");
  }
  const kind = promptsKindOf(project);
  const allowed = promptKeysFor(kind) as readonly string[];
  // 越界键 → 400：存了也永远不会生效，早暴露客户端 bug（文件读取侧则是忽略）
  const stray = Object.keys(data.prompts).filter((key) => !allowed.includes(key));
  if (stray.length > 0) {
    throw new HttpError(400, "VALIDATION_ERROR", `提示词「${stray.join(" / ")}」不属于该工作区，不能覆盖`);
  }
  try {
    writeBookPrompts(project.root, { enabled: data.enabled, prompts: data.prompts }, kind);
  } catch (err) {
    // normalizePrompts 的上限兜底（zod 已拦一次；这里防「绕过路由直接调」的错误外泄成 500）
    if (err instanceof RangeError) throw new HttpError(400, "VALIDATION_ERROR", err.message);
    throw err;
  }
  // 释放当前项目运行时：下一轮对话重建时重读书级覆盖（会话里的旧提示词由 pi 的 sections 补丁替换）。
  // 这是**有意**的连带效果：在途流已被上面的 409 挡住，未确认提案随运行时释放一起作废。
  disposeProjectRuntime();
  return okParsed(c, projectPromptsResSchema, promptsPayload(project), "PUT /project/prompts");
});

// ============ 备份管理（B2.2，「备份管理」节） ============
//
// 备份管道/保留策略/校验/恢复逻辑集中 backup.ts（与自动定时器同模块）；
// 本文件只挂端点：requireCurrentProject（无项目 → 409 NO_PROJECT_OPEN，与 /config 一致）。

// GET /api/v1/project/backups —— 备份列表（时间倒序；.backups/ 不存在 → 空数组不报错）
projectRoutes.get("/backups", (c) => {
  const project = requireCurrentProject();
  return c.json(ok({ backups: listBackups(project) }));
});

// POST /api/v1/project/backup —— 立即备份（手动触发；同款管道 + 保留策略清理）
// 请求体可选 name（手动备份自定义名称，trim 后 1-30 字符；形状校验 zod schema，
// 名称规范化/权威校验收敛 sanitizeBackupName → writeBackup 唯一执行点）。
// 手动备份文件名落类型段「手动」（<时间戳>-手动-<设备>[-<标签>][-人物N-设定N-章N].zip）
//
// 本端点的 400 文案有专属前缀且**刻意不带 fields**（历史契约）：统一成标准 ZodError 形状
//（zod 首条文案 + fields）属对外可见变更，见 `docs/design/backlog.md`「`POST /project/backup` 的 400 形状与其余端点不一致」，不在消重范围内改——
// 故这里保留一层本地转换，其余端点一律直接用 `parseJsonBody`。
async function parseBackupBody(c: Context) {
  try {
    // 空 body = {}（字段全可选：不带 body 也 200）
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
 // kind 显式传 "manual"：name undefined 时 writeBackup 内部不 sanitize、无标签段
  const backup = writeBackup(project, { name: data.name, kind: "manual" });
 // 自动推送（卡 7）：手动备份成功后无条件推一次（**fire-and-forget**，不 await；不受节流、不推进
 // lastAutoPushAt；推的内容 = 最新一份 = 刚生成的这份）。推送失败不影响备份响应
  void autoPushAfterManualBackup(project);
  return c.json(ok({ backup }));
});

// POST /api/v1/project/backup/rename —— 重命名备份（只改名称段，时间戳与 kind 保持）
//
// 请求体（projectBackupRenameReqSchema）：
// - fileName 必填：.backups/ 下可解析命名格式（parseBackupFileName 白名单校验 → 非法 400）
// - name 可选：非空 → sanitizeBackupName 规范化（非法 400）；空串/缺省 → 清除名称段
// 语义：重命名只改标签段（时间戳/类型/设备/统计保持原份的值，kind 不随重命名改变）；
// 幂等——新文件名与原文件名相同 → 返回当前条目（不报错）。备份不存在 → 404。
projectRoutes.post("/backup/rename", async (c) => {
  const project = requireCurrentProject(); // 无当前项目 → 409 NO_PROJECT_OPEN（与 /backup 一致）
  // 空 body / 非法 JSON → ZodError → errorHandler → 400 VALIDATION_ERROR（含 fields，与 /config PUT 同款语义）
  const data = await parseJsonBody(c, projectBackupRenameReqSchema);
  return c.json(ok({ backup: renameBackup(project, data.fileName, data.name) }));
});

// POST /api/v1/project/backup/restore —— 从备份恢复当前项目（覆盖恢复）
//
// 流程：
// 1. fileName 白名单校验（仅 .backups/ 下可解析命名格式，防路径穿越）→ 非法 400
// 2. 覆盖前自动快照（复用备份管道，参与保留策略——后悔药）→ 备份不存在 404
// 3. 备份包校验（zip/白名单//user_version 三态）→ 400/409 零触碰
// 4. 原子替换三文件 + 项目规则 + 重连 data.db + 同步内存 config + 重启定时器（restoreBackup）
projectRoutes.post("/backup/restore", async (c) => {
  const project = requireCurrentProject();
  // 在途对话 → 409：覆盖会释放运行时（中止在途流），先拦一次，不让一轮回复被静默掐断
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
    // 覆盖成功后释放运行时：否则复用中的旧提示词 / 旧项目规则会继续生效（20-context.md §1.1）
    disposeProjectRuntime();
    return c.json(ok({ restored: true as const, ...result }));
  } catch (err) {
    // P1-2：restore 失败——overwriteProjectFiles 已尝试恢复连接；重连失败时连接悬挂，
    // 清空单例（与 open 路由同款防御），后续请求 409 而非 500
    rethrowGuardingDanglingProject(err);
  }
});

// POST /api/v1/project/rename —— 重命名当前书籍（同名并存场景的区分配套；
// 修正 f4424b7：仅当前打开项目，与导出按钮一致）
//
// 流程：
// 1. 校验新名（同创建规则：禁路径分隔符/纯点/控制字符 → 400 VALIDATION_ERROR）
// 2. 目标 books/<新名>/ 已存在且非当前书自身目录 → 409 PROJECT_ALREADY_EXISTS
// 3. 原子移动：先更新 project.json 内 name（原目录原子写）→ **关库** → renameSync 移动目录
// → 重新打开新目录的库；移动失败 → 还原 name 并把库接回原目录（回滚，不留下半成品）；
// .backups/ 随目录移动自然携带。**关库不可省**：Windows 上 sqlite 句柄会锁住目录——
// 移动「打开中的文件/目录」在 POSIX 合法（Linux CI 永远绿），Windows 上必报 EPERM。
// 4. 引用同步：project.root 指向新目录（定时器持有同一 project 引用，tick 内按
// project.root 计算路径，自动跟随）；会话/历史按 id 不受影响
/**
 * 把当前项目的库连接切到 `dir`（**同一条打开管道** = `openProjectDatabase`）。
 *
 * 配套 `POST /rename` / 任何「移动目录再继续用」的入口：移动前必须 `closeProject`
 * （Windows 上 sqlite 句柄会锁住目录），移动后在这里重新打开。重开失败时连接已悬挂，
 * 交给 `rethrowGuardingDanglingProject` 清空单例——后续请求 409 NO_PROJECT_OPEN，而不是落到 500。
 */
function reopenDatabaseAt(project: ProjectContext, dir: string): void {
  try {
    project.db = openProjectDatabase(dir).db;
  } catch (err) {
    rethrowGuardingDanglingProject(err);
  }
}

projectRoutes.post("/rename", async (c) => {
  const project = requireCurrentProject(); // 无当前项目 → 409 NO_PROJECT_OPEN
  const root = requireProjectRoot();
  const raw = await c.req.json().catch(() => null);
  const name =
    typeof raw === "object" && raw !== null && typeof (raw as Record<string, unknown>).name === "string"
      ? ((raw as Record<string, unknown>).name as string).trim()
      : "";
  validateBookName(name); // 400（缺字段/非法字符）

 // 仅支持移动「该工作区 kind 对应目录」下的直接子目录（创作根自身是项目时不可改名——
 // 移动创作根会破坏书架语义；目录名一律取 shared WORKSPACE_DIRS，本文件不手抄字面量）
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
 // 目录名未变（自身）→ 幂等成功（name 已是目录名，无需写盘）
    return c.json(ok({ renamed: true as const, path: oldDir, name }));
  }
  if (existsSync(targetDir)) {
    throw new HttpError(409, "PROJECT_ALREADY_EXISTS", `同名工作区已存在: ${name}`);
  }

 // 原子移动：先写新 name 到原目录 → 关库 → rename 移动目录 → 接回新路径的库
  const oldName = project.config.name;
  const written = { ...project.config, name, updated_at: nowIso() };
  writeProjectFile(oldDir, written);
  closeProject(project);
  try {
    renameSync(oldDir, targetDir);
  } catch (err) {
 // 回滚：目录未移动，还原 project.json 内 name（不留下半成品）并把库接回原目录
    writeProjectFile(oldDir, { ...written, name: oldName, updated_at: nowIso() });
    reopenDatabaseAt(project, oldDir);
    throw err; // → errorHandler 500 INTERNAL_ERROR
  }
  reopenDatabaseAt(project, targetDir);

  // 引用同步：当前项目路径指向新目录（config 内存同步为写盘值；会话按 id 不受影响）
  project.root = targetDir;
  project.config = written;
  // lastProject 跟随新目录：否则重启后按旧路径直达——目录已不在，启动恢复只能退回书架
  writeLastProject(root, targetDir);

 // 云端书目录跟随改名（卡 4）：**不阻塞本地改名**（云端慢/不可达时改名照常成功）；
 // 失败只记日志——下一轮同步按 `-<projectId>` 回退扫描仍能定位（云端目录名暂时落后）
  void renameCloudDir(project).catch((err: unknown) => {
    console.error("[cloud] 云端书目录改名失败（不阻塞本地改名，下次同步会按 id 重新定位）:", err);
  });

  return c.json(ok({ renamed: true as const, path: targetDir, name }));
});

/**
 * 删书前置推送（`POST /project/delete` 第 1 步）：打包一份最新备份并推送。
 *
 * - **当前打开的书**：复用现有连接（`getCurrentProject`）走备份管道；
 * - **未打开的书**：临时 `openDatabase` data.db → 打包 → 关闭（同 `snapshotBookDir` 管道）；
 *   **不走 `openProjectDatabase`**——删书不该触发迁移/重建（删前最后一步只读不写结构）。
 *
 * @returns 本次推送的备份文件名
 * @throws 推送链路原错误（HttpError 502 CLOUD_* / 409；其他 → 500）
 */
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

// POST /api/v1/project/delete —— 删除书架中的一个工作区（本地目录；可选云端目录）；
// 两种 kind 同口径（目录约束按该工作区 kind 对应的 `WORKSPACE_DIRS` 目录）。
//
// 契约 = `docs/api/10-api-project.md` §POST /project/delete、`docs/design/40-cloud-sync.md` §4 / §8.5。
// **删除不可恢复**：该工作区 `.backups/` 在工作区目录内，随目录一并消失 → 有云同步记录的
// 工作区删前必推一份最新副本（不变式：删前必有一份**不在同一磁盘上**的副本，或用户明确的 `force`）。
// 删除顺序（当前书先收尾）：closeProject + setCurrentProject(null)（该单点释放会话运行时与定时器）
// + 抹 lastProject → rm；非当前书直接 rm（不碰当前项目的任何运行态）。
// `delete_remote` 在本地删除**之后**执行，best-effort（失败只回 `remoteError`，本地已删不回退）。
projectRoutes.post("/delete", async (c) => {
  const root = requireProjectRoot();
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR（含 fields）
  const data = await parseJsonBody(c, projectDeleteReqSchema);
  const dir = resolveProjectDir(data.path); // 绝对路径 + 规范化 + 链接校验（不存在/链接跳转 → 400）
  const config = readProjectFile(dir); // 目录不含 project.json → 400（同 open 口径）
  if (config === null) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `目标目录不含 project.json，不是工作区: ${dir}`);
  }
 // 只删「该工作区 kind 对应目录」的**直接子目录**（创作根自身、嵌套目录、工作区目录之外一律拒——
 // 路径归一后比较，不再拼用户输入）；kind 取 project.json 的 kind 经 shared 兜底（缺 kind → novel），
 // 目录名取 shared WORKSPACE_DIRS——两处都不手抄字面量
  if (dirname(dir) !== workspaceDirOf(root, config.kind)) {
    throw new HttpError(400, "INVALID_PROJECT_PATH", `仅支持删除创作根工作区目录下的工作区: ${dir}`);
  }

 // 前置推送（判据**纯本地**：云盘已配置 **且** 该书有同步记录（推过/拉过）；其余情况零云端请求）
  const stateBefore = readBookState(config.id);
  const webdav = readWebdavConfig();
  let pushed: { fileName: string } | undefined;
  if (webdav !== null && stateBefore !== null) {
    try {
      pushed = await pushLatestBackupBeforeDelete(dir, config);
    } catch (err) {
      if (data.force !== true) throw err; // 不删：原错误码透传（502 CLOUD_* / 409 CLOUD_CONFLICT / 500 INTERNAL_ERROR）
      console.error(`[cloud] 删书前置推送失败，force 继续删除: ${dir}`, err);
    }
  }

 // 删除：当前书先收尾（关连接 + 清单例 → 释放会话运行时、停定时器）
  const current = getCurrentProject();
  if (current !== null && current.root === dir) {
    closeProject(current);
    setCurrentProject(null);
    clearLastProject(root); // 下次启动回书架，不指向已删目录
  }
  rmSync(dir, { recursive: true, force: true });

 // 云端书目录删除（本地删除之后；目录名只认 book state 的记录，**不猜**；失败不回退本地结果）
  let remoteDeleted = false;
  let remoteError: { code: string; message: string } | undefined;
  if (data.delete_remote === true) {
    // 目录名在**前置推送之后**重读：原来没有 `dirName` 的书，推送成功会把这次建/用的目录名写回 state；
    // 照推送前的快照取名字就会漏掉刚推上去的那份（只回 remoteError，一次 DELETE 都不发）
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
        await createWebdavClient(webdav).removeDir(dirName); // 集合删除：尾斜杠 + Depth: infinity 由客户端负责
        deleteBookState(config.id); // 云端已删 → 清掉该书 state（失败静默，不影响已删结果）
        remoteDeleted = true;
      } catch (err) {
        remoteError = {
          code: err instanceof HttpError ? err.code : "INTERNAL_ERROR",
          message: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }

  return c.json(
    ok({
      deleted: true as const,
      path: dir,
      ...(pushed !== undefined ? { pushed } : {}),
      ...(remoteDeleted ? { remoteDeleted: true as const } : {}),
      ...(remoteError !== undefined ? { remoteError } : {}),
    }),
  );
});
