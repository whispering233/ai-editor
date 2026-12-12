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
  config: ProjectConfig | null;
  configLoading: boolean;
  loadError: string | null;
  outline: OutlineTree | null;
  outlineLoading: boolean;
  outlineError: string | null;
  outlineWithMetadata: boolean;
  bookshelf: ProjectList | null;
  bookshelfLoading: boolean;
  bookshelfError: string | null;
  agents: ProjectAgents | null;
  agentsProjectId: string | null;
  agentsLoading: boolean;
  agentsError: string | null;
  agentsExternalModified: boolean;
  loadConfig: () => Promise<void>;
  updateConfig: (patch: UpdateProjectConfigBody) => Promise<void>;
  loadOutline: (options?: { withMetadata?: boolean }) => Promise<void>;
  patchChapterMetadata: (chapterId: string, patch: { textLength: number; documentUpdatedAt: string }) => void;
  loadBookshelf: () => Promise<void>;
  openProjectAt: (path: string) => Promise<void>;
  createProjectAt: (path: string, config?: CreateProjectBody["config"]) => Promise<void>;
  closeProject: () => Promise<void>;
  loadAgents: () => Promise<void>;
  saveAgents: (content: string) => Promise<void>;
}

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
    if (configPromise !== null) return configPromise;
    const promise = (async () => {
      set({ configLoading: true });
      try {
        const config = await getProjectConfig();
        set({ config, loadError: null });
      } catch (err) {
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
    await get().loadConfig();
  },

  loadOutline: async (options) => {
    if (get().outlineLoading) return;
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
      if (patched === null) return node;
      changed = true;
      return patched as OutlineVolume | OutlineChapter;
    });
    if (!changed) return;
    set({ outline: { ...outline, children } });
  },

  loadBookshelf: async () => {
    if (get().bookshelfLoading) return;
    set({ bookshelfLoading: true });
    try {
      const bookshelf = await listProjects();
      set({ bookshelf, bookshelfError: null });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR";
      set({ bookshelf: null, bookshelfError: code });
    } finally {
      set({ bookshelfLoading: false });
    }
  },

  openProjectAt: async (path) => {
    const res = await apiOpenProject(path);
    set({ config: res.config, loadError: null });
    set({ agents: null, agentsProjectId: null, agentsError: null, agentsExternalModified: false });
    useUiStore.getState().clearFocusOutlineNode();
    if (res.rebuilt) {
      useUiStore
        .getState()
        .showToast(
          `项目已按新版本重建${res.fromVersion !== undefined ? `（v${res.fromVersion}）` : ""}，备份已保留`,
        );
    } else if (res.migrated) {
      useUiStore
        .getState()
        .showToast(
          `项目数据已自动升级${res.fromVersion !== undefined ? `（v${res.fromVersion} → 当前版本）` : ""}，快照已保留`,
        );
    }
    await get().loadOutline();
  },

  createProjectAt: async (path, config) => {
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
    useUiStore.getState().clearFocusOutlineNode();
  },

  loadAgents: async () => {
    if (get().agentsLoading) return;
    set({ agentsLoading: true });
    try {
      const res = await getProjectAgents();
      const prev = get().agents;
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
    set({
      agents: { content, exists: true, updatedAt: res.updatedAt },
      agentsProjectId: get().config?.id ?? null,
      agentsError: null,
      agentsExternalModified: false,
    });
  },
}));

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

export function findOutlineNodeTitle(tree: OutlineTree | null, id: string | null): string | null {
  if (!tree || !id) return null;
  for (const child of tree.children) {
    const found = findNodeInTree(child, id);
    if (found) return found.title;
  }
  return null;
}

export function buildWorkspacePath(rootPath: string, kind: WorkspaceKind, name: string): string {
  return `${rootPath.replace(/\/+$/, "")}/${WORKSPACE_DIRS[kind]}/${name.trim()}`;
}
