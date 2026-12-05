// 创作根与工作区目录能力（书架列表 / 项目创建与打开 / 启用恢复 / 云端导入共用）。
//
// 为什么单开一个模块：这些能力原先住在 `routes/project.ts` 里，`routes/cloud.ts` 直接从**另一个
// 路由模块** import 4 个 helper（route→route 依赖）。它们描述的是「工作区布局事实」，不是项目端点。
//
// 边界：只管路径与目录事实（存在性 / 规范化 / 去重名），不新增 HTTP 语义——`HttpError` 只用于
// 调用方本来就要的 400 `INVALID_PROJECT_PATH`（create / open 共用同一句口径）。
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

/** 创作根（工作区模式：创作根 / `<kind 目录>/<名字>/`）；null = 未初始化 */
let projectRoot: string | null = null;

/** 设置创作根（index.ts startServer 调用；测试隔离用传 null 重置） */
export function setProjectRoot(root: string | null): void {
  projectRoot = root;
}

/** 读创作根（未初始化 → null） */
export function getProjectRoot(): string | null {
  return projectRoot;
}

/**
 * 创作根（必填版）：未注入 → 500 `INTERNAL_ERROR`。
 * 这是**装配错误**（`startServer` 未调 `setProjectRoot`），不是用户输入错误，故按内部错误报。
 * 原先是 5 处逐字重复的 `if (projectRoot === null) throw ...`（project 路由 4 处 + 云端导入 1 处）。
 */
export function requireProjectRoot(): string {
  if (projectRoot === null) {
    throw new HttpError(500, "INTERNAL_ERROR", "创作根未初始化（startServer 未调用 setProjectRoot）");
  }
  return projectRoot;
}

/**
 * 规范化并校验项目路径（create/open 通用）：
 *
 * 1. **必须是绝对路径**：要求绝对路径；path.resolve 对相对输入会基于
 * process.cwd 折叠，语义歧义（cwd 变化结果即变），显式拒绝
 * 2. **path.resolve 规范化**：折叠 `..` 与重复分隔符（防 `..` 逃逸——规范化后即为最终操作目录，
 * 不再拼接用户输入）
 * 3. **realpath 一致性校验**：解析后的真实路径（符号链接展开）必须与规范化路径一致，否则拒绝——
 * 校验语义（「防越权读写任意目录」）：本应用单项目根模型下「允许范围」即规范化后的
 * 路径本身，符号链接会把读写导向意外位置（链接指向任意目录即越权），故链接跳转一律拒绝
 *
 * 调用方约定：create 流程在调用前先 mkdirSync（目录可能尚不存在，realpath 需要目录存在）；
 * open 流程目录不存在时 realpath 抛错 → 同样 400。
 *
 * @param rawPath 用户提供的路径（绝对路径）
 * @returns 规范化后的项目目录绝对路径
 * @throws HttpError 400 INVALID_PROJECT_PATH
 */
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

/**
 * project.json 的 mtime（ISO 8601）：旧文件缺 `updated_at` 时的书架排序 / 展示兜底。
 * statSync 失败（探测与 stat 之间的竞态删除）按 epoch 0 给值——排序退化可接受，绝不因此 500。
 */
function projectFileMtime(dir: string): string {
  try {
    return statSync(join(dir, PROJECT_FILE_NAME)).mtime.toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

/**
 * 扫描某工作区目录（创作根/<kind 目录>/）下含 project.json 的直接子目录。
 * 目录名一律取 shared 常量表（WORKSPACE_DIRS）；`kind` 取 file 内 kind 经 shared 兜底后的值
 * （旧文件缺 kind → novel），不取目录名——目录只决定扫描范围。
 * 损坏的 project.json **不抛错**：该书不列出，但记入 `unreadable`（列表必须让其余书可打开；
 * open 那条路径仍按坏数据报错）。
 *
 * 参数顺序是 `(kind, root)`（与 `workspaceDirOf(root, kind)` 相反）：调用点都写作
 * `WORKSPACE_KINDS.map((kind) => listWorkspaceDir(kind, root))`，改动顺序会牵动全部调用点。
 */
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
    if (config === null) continue; // 无 project.json = 不是工作区
    const bookKind = resolveWorkspaceKind(config.kind); // 读侧兜底：旧文件缺 kind → novel
    books.push({
      id: config.id,
      name: entry.name,
      path: dir,
      kind: bookKind,
      // authorId：有值当且仅当 kind = practice 且 author_id 命中预置作家清单（缺失 / 未知 → null；
      // 客户端据此与预置作家清单对应，解析不到的练习行不展示）
      authorId: bookKind === "practice" ? (resolveAuthor(config.author_id)?.id ?? null) : null,
      // 时间戳是「声明可缺省、消费时必填」的字段：`validateProjectFile` 不拦缺失（避免旧文件误伤），
      // 故这里不能直接透传——缺 `updated_at` 时回落 project.json 的 mtime，让旧 / 手改文件照常列出
      updatedAt: config.updated_at ?? projectFileMtime(dir),
    });
  }
  return { books, unreadable };
}

/**
 * 书名合法性（纯判定，不抛）：与 client 同规则——禁路径分隔符/纯点/控制字符。
 * 导出供 `/cloud/import-book` 复用（那份书名有两种来源：云端目录名、包内 project.json——后者
 * 只经「非空字符串」校验，拼 `books/<书名>/` 前必须过同一道规则，否则可逃出 books/）。
 */
export function isBookNameValid(name: string): boolean {
  return name !== "" && !/[\\/]|^\.+$|[\u0000-\u001f]/.test(name);
}

/**
 * 按 project_id 在创作根下定位工作区目录（唯一 key = project_id）：
 * 遍历**各工作区目录**（`WORKSPACE_KINDS` 全量，不只 books/——练习工作区同在书架列表里）
 * 下各子目录的 project.json 读 id 比对；无匹配返回 null。
 * 命中时一并返回**目录位置推出的 kind**（命中路径就是该 kind 目录的直接子目录）——
 * 覆盖恢复的 kind 归一用它（目录是事实，不读包内 kind）。
 * 损坏的 project.json 抛错向上传播（云端恢复面：坏数据不静默吞；书架 list 另走 `unreadable` 容错）。
 * 导出供 `/cloud/remote-books`（`localExists`）与 `/cloud/import-book`（同 id 拒重复导入）复用。
 */
export function findBookDirById(root: string, id: string): { dir: string; kind: WorkspaceKind } | null {
  for (const kind of WORKSPACE_KINDS) {
    const kindDir = workspaceDirOf(root, kind);
    let entries: Dirent[];
    try {
      entries = readdirSync(kindDir, { withFileTypes: true });
    } catch {
      continue; // 该工作区目录不存在 → 此类无工作区（新建创作根的常态）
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

/**
 * 新工作区目标目录去重（import / 云端导入节）：`<kind 目录>/<name>/` 已存在 →
 * `<kind 目录>/<name> (N)/`（N 为最小正整数，从 2 起，避免与去重命名惯例冲突）；
 * 返回去重后的目录绝对路径。project.json 内部 name 由调用方同步为去重名
 * （「目录名 = 名字」不变式）。
 *
 * `kind` 取**包内 project.json** 的值（备份是权威）——目录名一律取 shared `WORKSPACE_DIRS`。
 */
export function uniqueBookDir(root: string, name: string, kind: WorkspaceKind): string {
  const kindDir = workspaceDirOf(root, kind);
  let candidate = join(kindDir, name);
  for (let n = 2; existsSync(candidate); n++) {
    candidate = join(kindDir, `${name} (${n})`);
  }
  return candidate;
}