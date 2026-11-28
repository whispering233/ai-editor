// 项目状态（config + outline 树——顶栏标题映射、多页共用，避免重复请求）
// S1.4 扩展：loadError（区分「未打开项目」与网络失败）、openProjectAt/createProjectAt/closeProject
import { create } from "zustand";
import { WORKSPACE_DIRS } from "@whispering233/ai-editor-shared";
import type {
  OutlineChapter,
  OutlineNode,
  OutlineTree,
  OutlineVolume,
  ProjectAgents,
  ProjectConfig,
  WorkspaceKind,
} from "@whispering233/ai-editor-shared";
import {
  ApiError,
  closeProject as apiCloseProject,
  createProject as apiCreateProject,
  getOutline,
  getProjectAgents,
  getProjectConfig,
  listProjects,
  openProject as apiOpenProject,
  saveProjectAgents as apiSaveProjectAgents,
  updateProjectConfig as apiUpdateConfig,
  type CreateProjectBody,
  type ProjectList,
  type UpdateProjectConfigBody,
} from "../lib/api";
import { useUiStore } from "./ui";

interface ProjectState {
 /** 项目配置（GET /project/config）；null = 未加载/加载失败 */
  config: ProjectConfig | null;
  configLoading: boolean;
 /** 配置加载失败的错误码（"NO_PROJECT_OPEN" / CLIENT_NETWORK_ERROR 等；null = 无错误/未加载） */
  loadError: string | null;
 /** 大纲树（GET /outline）；null = 未加载/加载失败 */
  outline: OutlineTree | null;
  outlineLoading: boolean;
 /** 最近一次大纲加载的错误码（null = 未加载/加载中/成功）——页面据此区分「首帧 / 加载中」与「失败」 */
  outlineError: string | null;
 /** 当前树是否带联查统计（loadOutline 的 withMetadata 口径）——展示字数的页面据此判断要不要补拉 */
  outlineWithMetadata: boolean;
 /** 书架（GET /project/list）；null = 未加载/加载失败 */
  bookshelf: ProjectList | null;
  bookshelfLoading: boolean;
 /** 书架加载失败的错误码（CLIENT_NETWORK_ERROR 等；null = 无错误/未加载） */
  bookshelfError: string | null;
 /** 项目规则文件 （GET /project/agents）；null = 未加载/加载失败 */
  agents: ProjectAgents | null;
 /** agents 数据所属项目 id（null = 无）——切换项目后旧数据不串项目（填充/外部修改检测防串） */
  agentsProjectId: string | null;
  agentsLoading: boolean;
 /** 加载失败的错误码（CLIENT_NETWORK_ERROR 等；null = 无错误/未加载） */
  agentsError: string | null;
 /** 外部修改检测：上次读取后文件 mtime 变化 → true（提示刷新/重新加载） */
  agentsExternalModified: boolean;
  loadConfig: () => Promise<void>;
 /** 更新配置（PUT /project/config，请求体 snake_case）；成功后重新拉取最新配置 */
  updateConfig: (patch: UpdateProjectConfigBody) => Promise<void>;
  loadOutline: (options?: { withMetadata?: boolean }) => Promise<void>;
 /** 保存成功后不可变补丁该章的 `metadata.textLength` + `metadata.documentUpdatedAt`（不重拉大纲树）；
  * 未命中 / 无树 → 不动 store */
  patchChapterMetadata: (chapterId: string, patch: { textLength: number; documentUpdatedAt: string }) => void;
 /** 刷新书架（GET /project/list）；失败记录 bookshelfError */
  loadBookshelf: () => Promise<void>;
 /** 打开项目（POST /project/open）：成功刷新 config/outline；rebuilt 时 toast 提示 */
  openProjectAt: (path: string) => Promise<void>;
  /** 创建项目（POST /project/create）后**接着打开**（create 本身不打开项目，见 S1.2）；
   * `config.kind` 落工作区类型（缺省 novel）、`config.author_id` 落练习工作区关联的预置作家 */
  createProjectAt: (path: string, config?: CreateProjectBody["config"]) => Promise<void>;
 /** 关闭当前项目（POST /project/close）：清空本地 config/outline */
  closeProject: () => Promise<void>;
 /** 加载项目规则文件 （GET /project/agents）；含外部修改检测（mtime 比对） */
  loadAgents: () => Promise<void>;
 /** 保存项目规则文件 （PUT /project/agents）；成功后更新本地基线（新 mtime） */
  saveAgents: (content: string) => Promise<void>;
}

/** 配置加载在途 Promise（loadConfig 的并发语义：共享同一在途请求）——
 * 不能只靠 `configLoading` 早退：早退会把「加载中」误报为「已完成」，await 的调用方拿到 null 当作
 * 「无项目」（开机直达上次书籍的首帧判定就要等真实结果）。*/ 
let configPromise: Promise<void> | null = null;

export const useProjectStore = create<ProjectState>((set, get) => ({
  config: null,
  configLoading: false,
  loadError: null,
  outline: null,
  outlineLoading: false,
  outlineError: null,
  outlineWithMetadata: false,
  bookshelf: null,
  bookshelfLoading: false,
  bookshelfError: null,
  agents: null,
  agentsProjectId: null,
  agentsLoading: false,
  agentsError: null,
  agentsExternalModified: false,

  loadConfig: () => {
 // 在途复用：同一请求共用一个 Promise（多调用点并发时只发一次，且都等到真实结果）
    if (configPromise !== null) return configPromise;
    const promise = (async () => {
      set({ configLoading: true });
      try {
        const config = await getProjectConfig();
        set({ config, loadError: null });
      } catch (err) {
 // 区分「未打开项目」（NO_PROJECT_OPEN，页面显示开/建引导）与网络/其他失败
        const code = err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR";
        set({ config: null, loadError: code });
      } finally {
        set({ configLoading: false });
      }
    })();
    configPromise = promise;
    void promise.finally(() => {
      if (configPromise === promise) configPromise = null;
    });
    return promise;
  },

  updateConfig: async (patch) => {
    await apiUpdateConfig(patch);
 // 服务端仅返回 {updated:true}，重新拉取保证本地一致（currentPosition 变更后同步刷新）
    await get().loadConfig();
  },

  loadOutline: async (options) => {
    if (get().outlineLoading) return;
    // withMetadata 按页开启（卡 12.5）：带 stats 的树供大纲页/章详情页展示章的 textLength
    const withMetadata = options?.withMetadata === true;
    set({ outlineLoading: true, outlineError: null });
    try {
      const outline = await getOutline({ withMetadata });
      set({ outline, outlineWithMetadata: withMetadata, outlineError: null });
    } catch (err) {
      set({
        outline: null,
        outlineWithMetadata: false,
        outlineError: err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR",
      });
    } finally {
      set({ outlineLoading: false });
    }
  },

  patchChapterMetadata: (chapterId, patch) => {
    const outline = get().outline;
    if (outline === null) return;
    let changed = false;
    const children = outline.children.map((node) => {
      const patched = patchChapterNode(node, chapterId, patch);
      if (patched === null) return node; // 未命中分支保持原引用
      changed = true;
      return patched as OutlineVolume | OutlineChapter;
    });
    if (!changed) return; // 未命中：不动 store（不换根引用）
    set({ outline: { ...outline, children } });
  },

  loadBookshelf: async () => {
    if (get().bookshelfLoading) return;
    set({ bookshelfLoading: true });
    try {
      const bookshelf = await listProjects();
      set({ bookshelf, bookshelfError: null });
    } catch (err) {
 // list 失败（网络等）：记录错误码，书架区显示重试
      const code = err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR";
      set({ bookshelf: null, bookshelfError: code });
    } finally {
      set({ bookshelfLoading: false });
    }
  },

  openProjectAt: async (path) => {
    const res = await apiOpenProject(path);
 // open 响应含完整 config（S1.2），直接用省一次请求；outline 需重新拉取（新项目树不同）
    set({ config: res.config, loadError: null });
  // 切换项目后清空规则缓存（旧项目数据不串项目；设置页按项目重新加载）
    set({ agents: null, agentsProjectId: null, agentsError: null, agentsExternalModified: false });
 // L3（oracle U4 审核）：切项目后清除未消费的大纲定位目标（旧 id 对新树无意义，防残留）
    useUiStore.getState().clearFocusOutlineNode();
    if (res.rebuilt) {
 // 删库重建提示（「向客户端提示已重建」）
      useUiStore
        .getState()
        .showToast(
          `项目已按新版本重建${res.fromVersion !== undefined ? `（v${res.fromVersion}）` : ""}，备份已保留`,
        );
    } else if (res.migrated) {
 // 前向迁移提示（旧版本经增量迁移自动升级，数据保全；与 rebuilt 互斥）
      useUiStore
        .getState()
        .showToast(
          `项目数据已自动升级${res.fromVersion !== undefined ? `（v${res.fromVersion} → 当前版本）` : ""}，快照已保留`,
        );
    }
    await get().loadOutline();
  },

  createProjectAt: async (path, config) => {
 // create 不打开项目（S1.2：open 才打开）；创建成功 → open 进入项目
    await apiCreateProject(path, config);
    await get().openProjectAt(path);
  },

  closeProject: async () => {
    await apiCloseProject();
    set({
      config: null,
      loadError: null,
      outline: null,
      outlineError: null,
      outlineWithMetadata: false,
      agents: null,
      agentsProjectId: null,
      agentsError: null,
      agentsExternalModified: false,
    });
 // L3（oracle U4 审核）：关闭项目同样清除未消费的大纲定位目标
    useUiStore.getState().clearFocusOutlineNode();
  },

  loadAgents: async () => {
 // 并发防抖：已在加载中则跳过
    if (get().agentsLoading) return;
    set({ agentsLoading: true });
    try {
      const res = await getProjectAgents();
      const prev = get().agents;
 // 外部修改检测：已有基线（非 null）且新 mtime 与基线不同 → 外部修改
 //（文件在文件管理器中直接编辑后 mtime 变化；首次加载无基线不误报）
      const externalModified =
        prev !== null && prev.updatedAt !== null && res.updatedAt !== null && prev.updatedAt !== res.updatedAt;
      set({
        agents: res,
        agentsProjectId: get().config?.id ?? null,
        agentsError: null,
        agentsExternalModified: externalModified,
      });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR";
      set({ agents: null, agentsProjectId: null, agentsError: code });
    } finally {
      set({ agentsLoading: false });
    }
  },

  saveAgents: async (content) => {
    const res = await apiSaveProjectAgents(content);
 // 更新本地基线：写入后 mtime 即新基线（外部修改检测用）；空串保存 = 清空规则（文件保留，exists 稳定）
    set({
      agents: { content, exists: true, updatedAt: res.updatedAt },
      agentsProjectId: get().config?.id ?? null,
      agentsError: null,
      agentsExternalModified: false,
    });
  },
}));

/**
 * 不可变补丁章 metadata：命中 → 新节点（合并 metadata）；未命中 → null（调用方保持原引用）。
 * 祖先链只在子孙变化时浅拷贝，未变化分支保持原引用。
 */
function patchChapterNode(
  node: OutlineNode,
  chapterId: string,
  patch: { textLength: number; documentUpdatedAt: string },
): OutlineNode | null {
  if (node.type === "chapter" && node.id === chapterId) {
    return { ...node, metadata: { ...node.metadata, ...patch } };
  }
  const children = (node as { children?: OutlineNode[] }).children;
  if (children === undefined) return null;
  let changed = false;
  const next = children.map((child) => {
    const patched = patchChapterNode(child, chapterId, patch);
    if (patched === null) return child;
    changed = true;
    return patched;
  });
  return changed ? ({ ...node, children: next } as OutlineNode) : null;
}

/** 在大纲树中按 id 递归查找节点（null = 未找到） */
function findNodeInTree(node: OutlineNode, id: string): OutlineNode | null {
  if (node.id === id) return node;
  if ("children" in node && node.children) {
    for (const child of node.children) {
      const found = findNodeInTree(child, id);
      if (found) return found;
    }
  }
  return null;
}

/** 按 id 查找节点标题（顶栏「阅读进度」展示用：从本地 outline 树映射 id→title） */
export function findOutlineNodeTitle(tree: OutlineTree | null, id: string | null): string | null {
  if (!tree || !id) return null;
  for (const child of tree.children) {
    const found = findNodeInTree(child, id);
    if (found) return found.title;
  }
  return null;
}

/**
 * 工作区目录路径：`{rootPath}/{WORKSPACE_DIRS[kind]}/{名字}`
 *（小说 = 创作根/books/<书名>/、练习 = 创作根/practice/<名字>/；目录名映射唯一定义 = shared
 * `WORKSPACE_DIRS`，客户端不得复述 `books` / `practice` 字面量）。
 * 名字去首尾空白后直接作目录名（中文/空格均可，服务端 create 接受任意目录名）；rootPath 尾斜杠归一化。
 */
export function buildWorkspacePath(rootPath: string, kind: WorkspaceKind, name: string): string {
  return `${rootPath.replace(/\/+$/, "")}/${WORKSPACE_DIRS[kind]}/${name.trim()}`;
}
