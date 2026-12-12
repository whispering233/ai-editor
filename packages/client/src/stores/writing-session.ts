import { create } from "zustand";
import { readStatsHudPreference, writeStatsHudPreference } from "../lib/stats-hud";
import { applyActivity, type WritingSessionNumbers } from "../lib/writing-session";

interface WritingSessionState extends WritingSessionNumbers {
  projectId: string | null;
  visible: boolean;
  dismissed: boolean;
  hasAutoOpened: boolean;
  saveVersion: number;
  hudEnabled: boolean;
  syncProject: (projectId: string | null) => void;
  recordDelta: (projectId: string, delta: number, now: number) => void;
  recordSave: () => void;
  setHudEnabled: (enabled: boolean) => void;
  open: () => void;
  dismiss: () => void;
}

const EMPTY_SESSION = {
  chars: 0,
  typingMs: 0,
  lastEditAt: null,
  visible: false,
  dismissed: false,
  hasAutoOpened: false,
  saveVersion: 0,
} as const;

export const useWritingSessionStore = create<WritingSessionState>((set, get) => ({
  ...EMPTY_SESSION,
  projectId: null,
  hudEnabled: readStatsHudPreference().enabled,

  syncProject: (projectId) => {
    if (get().projectId === projectId) return;
    set({ ...EMPTY_SESSION, projectId });
  },

  recordDelta: (projectId, delta, now) => {
    const state = get();
    const sameProject = state.projectId === projectId;
    const numbers = applyActivity(
      sameProject
        ? { chars: state.chars, typingMs: state.typingMs, lastEditAt: state.lastEditAt }
        : { chars: 0, typingMs: 0, lastEditAt: null },
      delta,
      now,
    );
    const autoOpen =
      state.hudEnabled &&
      delta > 0 &&
      !(sameProject && state.dismissed) &&
      !(sameProject && state.hasAutoOpened);
    set({
      projectId,
      ...numbers,
      visible: autoOpen || (sameProject ? state.visible : false),
      dismissed: sameProject ? state.dismissed : false,
      hasAutoOpened: (sameProject && state.hasAutoOpened) || delta > 0,
    });
  },

  recordSave: () => set((state) => ({ saveVersion: state.saveVersion + 1 })),

  setHudEnabled: (enabled) => {
    writeStatsHudPreference({ enabled });
    set(
      enabled
        ? { hudEnabled: true, visible: false, dismissed: false, hasAutoOpened: false }
        : { hudEnabled: false, visible: false, dismissed: true, hasAutoOpened: true },
    );
  },

  open: () => set({ visible: true }),

  dismiss: () => set({ visible: false, dismissed: true }),
}));