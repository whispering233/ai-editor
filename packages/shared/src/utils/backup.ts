import { MAX_BACKUP_NAME_LENGTH, MAX_DEVICE_NAME_LENGTH, type BackupKind, type BackupStats } from "../constants/backup.js";
import type { BackupEntry } from "../types/backup.js";

const NOVEL_BACKUP_FILE_NAME_PATTERN =
  /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(\d{3})-(手动|自动)-([^-/\\]+?)(?:-([^/\\]+?))?-人物(\d+)-设定(\d+)-章(\d+)\.zip$/;

const PRACTICE_BACKUP_FILE_NAME_PATTERN =
  /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(\d{3})-(手动|自动)-([^-/\\]+?)(?:-([^/\\]+?))?\.zip$/;

export interface ParsedBackupFileName {
  time: Date;
  kind: BackupKind;
  name?: string;
  device: string;
  stats?: BackupStats;
}

function parseBackupTimestamp(m: RegExpExecArray): Date | null {
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6]);
  const milli = Number(m[7]);
  const date = new Date(y, mo - 1, d, h, mi, s, milli);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== mo - 1 ||
    date.getDate() !== d ||
    date.getHours() !== h ||
    date.getMinutes() !== mi ||
    date.getSeconds() !== s ||
    date.getMilliseconds() !== milli
  ) {
    return null;
  }
  return date;
}

export function parseBackupFileName(fileName: string): ParsedBackupFileName | null {
  const novel = NOVEL_BACKUP_FILE_NAME_PATTERN.exec(fileName);
  if (novel !== null) {
    const time = parseBackupTimestamp(novel);
    if (time === null) return null;
    const result: ParsedBackupFileName = {
      time,
      kind: novel[8] === "手动" ? "manual" : "auto",
      device: novel[9],
      stats: { characters: Number(novel[11]), settings: Number(novel[12]), chapters: Number(novel[13]) },
    };
    if (novel[10] !== undefined) result.name = novel[10];
    return result;
  }
  const practice = PRACTICE_BACKUP_FILE_NAME_PATTERN.exec(fileName);
  if (practice === null) return null;
  const time = parseBackupTimestamp(practice);
  if (time === null) return null;
  const result: ParsedBackupFileName = {
    time,
    kind: practice[8] === "手动" ? "manual" : "auto",
    device: practice[9],
  };
  if (practice[10] !== undefined) result.name = practice[10];
  return result;
}

export function formatBackupFileName(
  date: Date,
  opts: { kind?: BackupKind; name?: string; device: string; stats?: BackupStats },
): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const pad3 = (n: number): string => String(n).padStart(3, "0");
  const base = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}${pad3(date.getMilliseconds())}`;
  const typeSegment = (opts.kind ?? "auto") === "auto" ? "自动" : "手动";
  const tag = opts.name !== undefined && opts.name.length > 0 ? `-${opts.name}` : "";
  const stats =
    opts.stats === undefined
      ? ""
      : `-人物${opts.stats.characters}-设定${opts.stats.settings}-章${opts.stats.chapters}`;
  return `${base}-${typeSegment}-${opts.device}${tag}${stats}.zip`;
}

export function sanitizeBackupName(raw: string): string | null {
  let name = raw.trim();
  if (name === "") return null;
  while (name.length >= 4 && /.zip$/i.test(name)) {
    name = name.slice(0, -4);
  }
  name = name.trim();
  if (name === "") return null;
  if (name.length > MAX_BACKUP_NAME_LENGTH) return null;
  if (/[\\/:*?"<>|\x00-\x1f\x7f]/.test(name)) return null;
  if (/^\.+$/.test(name)) return null;
  return name;
}

export function sanitizeDeviceName(raw: string): string | null {
  const name = raw.trim();
  if (name === "") return null;
  if (name.length > MAX_DEVICE_NAME_LENGTH) return null;
  if (/[\\/:*?"<>|\x00-\x1f\x7f-]/.test(name)) return null;
  if (/^\.+$/.test(name)) return null;
  return name;
}

export function deviceNameFromHostname(hostname: string): string {
  const first = hostname.trim().split(".")[0] ?? "";
  const mapped = first.replace(/[\\/:*?"<>|\x00-\x1f\x7f-]/g, "_").replace(/_+/g, "_");
  const trimmed = mapped.replace(/^[\s_]+|[\s_]+$/g, "");
  const cut = trimmed.slice(0, MAX_DEVICE_NAME_LENGTH).replace(/[\s_]+$/, "");
  return cut === "" ? "unknown" : cut;
}
export function toBackupEntry(
  fileName: string,
  parsed: ParsedBackupFileName,
  size: number,
  override?: { name?: string | undefined; stats?: BackupStats | undefined },
): BackupEntry {
  const name = override === undefined ? parsed.name : override.name;
  const stats = override === undefined ? parsed.stats : override.stats;
  return {
    fileName,
    size,
    createdAt: parsed.time.toISOString(),
    kind: parsed.kind,
    ...(name !== undefined ? { name } : {}),
    device: parsed.device,
    ...(stats !== undefined ? { stats } : {}),
  };
}
