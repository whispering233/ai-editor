import { create } from "zustand";
import type { CloudBackupEntry, CloudStatus } from "@whispering233/ai-editor-shared";
import {
  ApiError,
  createProjectBackup,
  getCloudStatus,
  getProjectBackups,
  pullCloudBackup,
  pushCloudBackup,
  type BackupEntry,
} from "../lib/api";
import { formatBytes } from "../lib/backup";
import { navigate } from "../hooks/use-route";
import { useProjectStore } from "./project";
import { useChatStore } from "./chat";
import { useUiStore } from "./ui";

export type SettingsBackupPane = "cloud";

export function cloudBadgeTone(status: CloudStatus | null): "error" | "warning" | null {
  if (status === null) return null;
  if (status.state === "conflict") return "error";
  if (status.state === "remote-ahead") return "warning";
  if (status.state === "local-ahead") return status.autoPush ? null : "warning";
  return null;
}

export function cloudErrorText(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.code !== "CLIENT_NETWORK_ERROR" ? err.message : fallback;
}

export function cloudToastText(message: string, max = 80): string {
  return message.length <= max ? message : `${message.slice(0, max)}…`;
}

interface CloudState {
  status: CloudStatus | null;
  statusFailed: boolean;
  localLatest: BackupEntry | null;
  localLatestUnavailable: boolean;
  busy: "refresh" | "push" | "pull" | null;
  lastError: string | null;
  conflictOpen: boolean;
  pullTarget: CloudBackupEntry | null;
  pendingSettingsPane: SettingsBackupPane | null;
  staleDialogOpen: boolean;

  refresh: () => Promise<CloudStatus | null>;
  clearStatus: () => void;
  syncNow: () => Promise<void>;
  push: (options?: { force?: boolean }) => Promise<void>;
  pushAfterFreshBackup: () => Promise<void>;
  pull: (entry?: CloudBackupEntry) => Promise<void>;
  openPullConfirm: (entry: CloudBackupEntry) => void;
  closePullConfirm: () => void;
  openConflict: () => void;
  closeConflict: () => void;
  pullConflictKeepCloud: () => Promise<void>;
  openStaleDialog: () => void;
  closeStaleDialog: () => void;
  requestCloudPane: () => void;
  consumePendingPane: () => void;
}

let inFlight: Promise<CloudStatus | null> | null = null;

export const useCloudStore = create<CloudState>((set, get) => ({
  status: null,
  statusFailed: false,
  localLatest: null,
  localLatestUnavailable: false,
  busy: null,
  lastError: null,
  conflictOpen: false,
  pullTarget: null,
  pendingSettingsPane: null,
  staleDialogOpen: false,

  refresh: async () => {
    if (inFlight !== null) return inFlight;
    const ownsBusy = get().busy === null;
    if (ownsBusy) set({ busy: "refresh" });
    inFlight = (async () => {
      try {
        const [next, backupsResult] = await Promise.all([
          getCloudStatus(),
          getProjectBackups()
            .then((res) => ({ ok: true as const, res }))
            .catch(() => ({ ok: false as const })),
        ]);
        set({
          status: next,
          statusFailed: false,
          localLatest: backupsResult.ok ? (backupsResult.res.backups[0] ?? null) : null,
          localLatestUnavailable: !backupsResult.ok,
        });
        return next;
      } catch {
        set({ statusFailed: true, status: null, localLatest: null });
        return null;
      } finally {
        if (ownsBusy) set({ busy: null });
      }
    })();
    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  },

  clearStatus: () =>
    set({
      status: null,
      statusFailed: false,
      localLatest: null,
      localLatestUnavailable: false,
      lastError: null,
      conflictOpen: false,
      pullTarget: null,
      staleDialogOpen: false,
      pendingSettingsPane: null,
    }),

  syncNow: async () => {
    if (get().busy !== null) return;
    const next = await get().refresh();
    if (next === null) {
      useUiStore.getState().showToast("云端状态读取失败，本地功能不受影响", "error");
      return;
    }
    const toast = (text: string, kind?: "success" | "error") => useUiStore.getState().showToast(text, kind);
    switch (next.state) {
      case "no-project":
        return;
      case "unconfigured":
        get().requestCloudPane();
        navigate("/preferences");
        return;
      case "unreachable":
        toast(`云端不可达${next.errorCode !== undefined ? `（${next.errorCode}）` : ""}，本地功能不受影响`, "error");
        return;
      case "synced":
        if (next.local?.backupStale === true) {
          get().openStaleDialog();
          return;
        }
        toast("已是最新（云端与本机一致）");
        return;
      case "local-ahead":
        if (next.local?.backupStale === true) {
          get().openStaleDialog();
          return;
        }
        await get().push();
        return;
      case "remote-ahead": {
        const head = next.remote?.backups[0];
        if (head !== undefined) get().openPullConfirm(head);
        return;
      }
      case "conflict":
        get().openConflict();
        return;
    }
  },

  push: async (options = {}) => {
    if (get().busy !== null) return;
    set({ busy: "push", lastError: null, staleDialogOpen: false });
    try {
      const res = await pushCloudBackup(options.force === true ? { force: true } : {});
      await get().refresh();
      const prunedNote = res.pruned.length > 0 ? `，已清理云端 ${res.pruned.length} 份旧备份` : "";
      const snapshotNote =
        res.snapshot !== undefined ? `；云端原版本已存为本地备份 ${res.snapshot.fileName}` : "";
      useUiStore.getState().showToast(`已推送到云端（${formatBytes(res.pushed.size)}）${prunedNote}${snapshotNote}`);
      set({ conflictOpen: false });
    } catch (err) {
      const message = cloudErrorText(err, "无法连接服务，推送结果未确认（可能已在服务端执行）");
      set({ lastError: message });
      if (err instanceof ApiError && err.code === "CLOUD_CONFLICT") set({ conflictOpen: true });
      useUiStore.getState().showToast(`${cloudToastText(message)}（详见下方状态行）`, "error");
    } finally {
      set({ busy: null });
    }
  },

  pushAfterFreshBackup: async () => {
    if (get().busy !== null) return;
    set({ staleDialogOpen: false, lastError: null });
    try {
      await createProjectBackup();
    } catch (err) {
      const message = cloudErrorText(err, "无法连接服务，备份结果未确认");
      set({ lastError: message });
      useUiStore.getState().showToast(`${cloudToastText(message)}（详见下方状态行）`, "error");
      return;
    }
    await get().push();
  },

  pull: async (entry) => {
    if (get().busy !== null) return;
    set({ busy: "pull", pullTarget: null, lastError: null });
    try {
      const res = await pullCloudBackup(entry !== undefined ? { fileName: entry.fileName } : {});
      await Promise.all([useProjectStore.getState().loadConfig(), useProjectStore.getState().loadOutline()]);
      useChatStore.getState().clearSessions();
      void useChatStore.getState().loadSessions();
      useUiStore.getState().notifyDataChanged();
      await get().refresh();
      useUiStore
        .getState()
        .showToast(`已从云端拉取，覆盖前状态已自动快照（${res.snapshot.fileName}）`);
      set({ conflictOpen: false });
    } catch (err) {
      const message = cloudErrorText(err, "无法连接服务，拉取结果未确认（可能已在服务端执行）");
      set({ lastError: message });
      useUiStore.getState().showToast(`${cloudToastText(message)}（详见下方状态行）`, "error");
    } finally {
      set({ busy: null });
    }
  },

  pullConflictKeepCloud: async () => {
    await get().pull(get().status?.remote?.backups[0]);
  },
  openPullConfirm: (entry) => set({ pullTarget: entry }),
  closePullConfirm: () => set({ pullTarget: null }),
  openConflict: () => set({ conflictOpen: true }),
  closeConflict: () => set({ conflictOpen: false }),
  openStaleDialog: () => set({ staleDialogOpen: true }),
  closeStaleDialog: () => set({ staleDialogOpen: false }),
  requestCloudPane: () => set({ pendingSettingsPane: "cloud" }),
  consumePendingPane: () => set({ pendingSettingsPane: null }),
}));
