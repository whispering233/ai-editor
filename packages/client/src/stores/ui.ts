import { create } from "zustand";
import type { ErrorCode } from "@whispering233/ai-editor-shared";
import type { ClientErrorCode } from "../lib/api";
import type { FocusContext } from "../lib/focus";

export type ToastKind = "success" | "error" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
  key?: string;
}

export interface ErrorBanner {
  code: ErrorCode | ClientErrorCode;
  message: string;
}

export interface ConfirmOptions {
  title: string;
  description?: string;
  danger?: boolean;
}

interface UiState {
  error: ErrorBanner | null;
  showError: (code: ErrorBanner["code"], message: string) => void;
  clearError: () => void;

  toast: Toast | null;
  showToast: (text: string, kind?: ToastKind, key?: string) => void;
  clearToast: () => void;

  confirmState: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  resolveConfirm: (ok: boolean) => void;

  focusOutlineNodeId: string | null;
  setFocusOutlineNode: (id: string) => void;
  clearFocusOutlineNode: () => void;

  currentFocus: FocusContext | null;
  setCurrentFocus: (ctx: FocusContext | null) => void;
  clearCurrentFocus: () => void;

  chatOpenRequest: number;
  requestOpenChat: () => void;

  focusMode: boolean;
  setFocusMode: (on: boolean) => void;

  chatPanelSuppressed: boolean;
  setChatPanelSuppressed: (on: boolean) => void;

  dataVersion: number;
  notifyDataChanged: () => void;
}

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
