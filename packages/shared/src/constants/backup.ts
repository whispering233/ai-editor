export const BACKUP_FREQUENCIES = [1, 5, 10, 15, 30, 60] as const;

export const DEFAULT_BACKUP_FREQUENCY_MINUTES = 10;

export const MAX_BACKUPS_PER_PROJECT = 20;

export const MAX_BACKUP_NAME_LENGTH = 30;

export const MAX_DEVICE_NAME_LENGTH = 16;

export type BackupKind = "auto" | "manual";

export const MAX_CLOUD_BACKUPS = 5;

export const AUTO_PUSH_THROTTLE_MS = 2 * 60 * 60 * 1000;

export interface BackupStats {
  characters: number;
  settings: number;
  chapters: number;
}
