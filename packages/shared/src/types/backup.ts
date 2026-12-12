import type { BackupKind, BackupStats } from "../constants/backup.js";

export interface BackupEntry {
  fileName: string;
  size: number;
  createdAt: string;
  kind: BackupKind;
  name?: string;
  device: string;
  stats?: BackupStats;
}
