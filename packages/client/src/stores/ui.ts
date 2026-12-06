// 全局 UI 状态（错误横幅 / toast / 确认对话框；§3.2 通用交互约定）
// 错误横幅：code + message，按错误码的引导文案由各页映射；toast：轻提示自动消失；
// 确认对话框：不可恢复操作（purge、物理删关系）必须二次确认并说明影响范围；软删/还原直接执行（H2）
import { create } from "zustand";
import type { ErrorCode } from "@whispering233/ai-editor-shared";
import type { ClientErrorCode } from "../lib/api";
import type { FocusContext } from "../lib/focus";

export type ToastKind = "success" | "error" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
  /** 同槽位升级键（DESIGN.md §Components「toast」）：同 key 的提示**替换**而非叠加——
   * 一次手动保存 + 存档只留一条（唯一使用方 = 保存链路） */
  key?: string;
}

/** 错误横幅内容（code + message） */
export interface ErrorBanner {
  code: ErrorCode | ClientErrorCode;
  message: string;
}

/** 确认对话框配置（不可恢复操作二次确认，说明影响范围） */
export interface ConfirmOptions {
  title: string;
  description?: string;
 /** 危险操作（purge/物理删关系）：按钮红色警示 */
  danger?: boolean;
}

interface UiState {
  error: ErrorBanner | null;
  showError: (code: ErrorBanner["code"], message: string) => void;
  clearError: () => void;

  toast: Toast | null;
 /** 轻提示（保存成功、已移入回收站等）；3s 自动消失；info = 中性引导提示；
  * key = 同槽位升级（同 key 替换旧提示，见 `Toast.key`；现有 key 四处 = 保存链路 / 缩放 / 调试页复制 / 聊天复制） */
  showToast: (text: string, kind?: ToastKind, key?: string) => void;
  clearToast: () => void;

 /** 进行中的确认对话框（含 resolve）；null = 无 */
  confirmState: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
 /** 发起二次确认，返回用户选择（Promise<boolean>） */
  confirm: (options: ConfirmOptions) => Promise<boolean>;
 /** 结束对话框（由 ConfirmDialog 组件调用） */
  resolveConfirm: (ok: boolean) => void;

 /**
 * 大纲定位目标节点 id（transient，U4 方案 A：跨页传参不侵入 hash 路由）：
 * 概览页点击「阅读进度」→ 设置后跳 #/outline；Outline 页消费（展开祖先 +
 * 滚动 + 临时高亮）后 clear。同一时刻仅一个定位请求，页面未消费前保留。
 */
  focusOutlineNodeId: string | null;
  setFocusOutlineNode: (id: string) => void;
  clearFocusOutlineNode: () => void;

 /**
 * 当前页面焦点（中栏右下「问 AI」悬浮按钮的数据源）——页面挂载/选中变化时上报
 * 「正在看什么」（focus_entity_type/id 或 focus_node_id）；悬浮按钮读它注入右栏聊天；
 * 路由切换时清空（页面卸载后旧焦点不残留）。
 */
  currentFocus: FocusContext | null;
  setCurrentFocus: (ctx: FocusContext | null) => void;
  clearCurrentFocus: () => void;

 /**
 * 打开右栏聊天的一次性请求（序号；瞬态、不持久化）：推演空态「先和 AI 讨论开篇」等入口调用；
 * 外壳订阅序号变化后展开/打开聊天并聚焦输入框。序号只增不清，外壳用 ref 比对只消费一次。
 */
  chatOpenRequest: number;
  requestOpenChat: () => void;

 /**
 * 专注模式（卡 13.4，仅章正文页）：**瞬态**——与其余写作偏好不同，**不进 localStorage**
 * （刷新即回常规布局）；离开正文页（路由变化）由 MainPanel 的路由守卫归零，不跨页残留。
 */
  focusMode: boolean;
  setFocusMode: (on: boolean) => void;

 /**
 * AI 右栏临时收起（章历史抽屉打开时）：**瞬态**、不改用户的栏位偏好（`ai-editor:panels`），
 * 抽屉关闭 / 卸载即还原；外壳据此在「用户偏好收起 ∪ 临时收起」时都不渲染右栏。
 */
  chatPanelSuppressed: boolean;
  setChatPanelSuppressed: (on: boolean) => void;

 /**
 * 数据版本信号（问题 1）：AI 提案确认写库后 / MainToolbar 刷新按钮点击时 +1，
 * 中栏数据页面（EntityList/EntityDetail/Outline/OutlineDetail/HookPanel/Trash/Dashboard）
 * 订阅本字段变化后重拉各自数据，实现「AI 改完数据中栏同步刷新」。
 * 触发点约定（避免滥用）：
 * - chat store confirmProposal **成功后**调用（reject 不改数据不触发；hook-panel 复合写
 * 是页面本地操作，S9.1 既有 reloadTick 自带刷新，不走全局信号）；
 * - MainToolbar 刷新按钮共用本信号（全中栏统一刷新入口，页面侧不再各自加刷新按钮）。
 * 页面消费用 ref 记上次版本守卫：dataVersion 初始 0，挂载时 ref 同步当前值，
 * 之后仅真实变化触发，避免首帧挂载重复拉取。
 */
  dataVersion: number;
  notifyDataChanged: () => void;
}

/** toast 快照保留时长（store 定时器 3s 后自动清空；FeedbackHost 桥接 antd message 时换算为秒作视觉时长） */
export const TOAST_DURATION_MS = 3_000;
let toastSeq = 0;

export const useUiStore = create<UiState>((set, get) => ({
  error: null,
  showError: (code, message) => set({ error: { code, message } }),
  clearError: () => set({ error: null }),

  toast: null,
  showToast: (text, kind = "success", key) => {
    const id = ++toastSeq;
    set({ toast: { id, kind, text, ...(key !== undefined ? { key } : {}) } });
 // 自动消失：仅清除本次这条（新 toast 会覆盖旧定时器场景由 id 比对兜底）
    setTimeout(() => {
      set((s) => (s.toast?.id === id ? { toast: null } : {}));
    }, TOAST_DURATION_MS);
  },
  clearToast: () => set({ toast: null }),

  confirmState: null,
  confirm: (options) =>
    new Promise<boolean>((resolve) => {
      set({ confirmState: { ...options, resolve } });
    }),
  resolveConfirm: (ok) => {
    const state = get().confirmState;
    if (!state) return;
    state.resolve(ok);
    set({ confirmState: null });
  },

  focusOutlineNodeId: null,
  setFocusOutlineNode: (id) => set({ focusOutlineNodeId: id }),
  clearFocusOutlineNode: () => set({ focusOutlineNodeId: null }),

  currentFocus: null,
  setCurrentFocus: (ctx) => set({ currentFocus: ctx }),
  clearCurrentFocus: () => set({ currentFocus: null }),

  chatOpenRequest: 0,
  requestOpenChat: () => set((s) => ({ chatOpenRequest: s.chatOpenRequest + 1 })),

  focusMode: false,
  setFocusMode: (on) => set({ focusMode: on }),

  chatPanelSuppressed: false,
  setChatPanelSuppressed: (on) => set({ chatPanelSuppressed: on }),

  dataVersion: 0,
  notifyDataChanged: () => set((s) => ({ dataVersion: s.dataVersion + 1 })),
}));
