import { BACKUP_FREQUENCIES, type BackupKind, type WorkspaceKind } from "@whispering233/ai-editor-shared";

export function formatBackupTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number): string => String(n).padStart(2, "0");
  const hhmmss = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  if (sameYear) return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hhmmss}`;
  return `${String(date.getFullYear()).slice(-2)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hhmmss}`;
}

export function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return "0 B";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export const BACKUP_FREQUENCY_OPTIONS: ReadonlyArray<{ value: number | null; label: string }> = [
  { value: null, label: "关闭" },
  ...BACKUP_FREQUENCIES.map((v) => ({ value: v, label: `每 ${v} 分钟` })),
];

export const BACKUP_KIND_LABELS: Record<BackupKind, string> = {
  auto: "自动",
  manual: "手动",
};

export function formatBackupStats(stats: { characters: number; settings: number; chapters: number }): string {
  return `人物${stats.characters} · 设定${stats.settings} · 章${stats.chapters}`;
}

export function formatBackupMeta(
  entry: {
    device: string;
    stats?: { characters: number; settings: number; chapters: number };
  },
  workspaceKind: WorkspaceKind,
): string {
  if (workspaceKind !== "novel" || entry.stats === undefined) return entry.device;
  return `${entry.device} · ${formatBackupStats(entry.stats)}`;
}

export type BackupFreshness = "remote" | "local" | "same";

export function compareBackupTime(
  remote: { createdAt: string } | null,
  local: { createdAt: string } | null,
): BackupFreshness | null {
  if (remote === null || local === null) return null;
  const r = Date.parse(remote.createdAt);
  const l = Date.parse(local.createdAt);
  if (Number.isNaN(r) || Number.isNaN(l)) return null;
  if (r === l) return "same";
  return r > l ? "remote" : "local";
}

export const BACKUP_FRESHNESS_LABELS: Record<BackupFreshness, string> = {
  remote: "云端更新",
  local: "本机更新",
  same: "相同",
};

export function formatSyncRow(
  entry: {
    createdAt: string;
    kind: BackupKind;
    name?: string;
    device: string;
    stats?: { characters: number; settings: number; chapters: number };
    size: number;
  },
  workspaceKind: WorkspaceKind,
): string {
  const parts = [formatBackupTime(entry.createdAt), BACKUP_KIND_LABELS[entry.kind]];
  if (entry.name !== undefined && entry.name !== "") parts.push(entry.name);
  parts.push(entry.device);
  if (workspaceKind === "novel" && entry.stats !== undefined) {
    parts.push(formatBackupStats(entry.stats));
  }
  parts.push(formatBytes(entry.size));
  return parts.join(" · ");
}
