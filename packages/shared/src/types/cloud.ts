import type { BackupEntry } from "./backup.js";

export interface CloudWebdavConfig {
  url: string;
  username: string;
  password: string;
  device?: string;
}

export interface CloudAutoPushError {
  code: string;
  message: string;
  at: string;
}

export interface CloudBookSyncState {
  dirName?: string;
  lastPushedFileName?: string;
  lastSeenHeadFileName?: string;
  lastSyncAt?: string;
  lastSeenCloudFiles?: string[];
  baseEntries?: string[];
  lastAutoPushAt?: string;
  lastAutoPushError?: CloudAutoPushError;
}

export interface CloudConfigFile {
  webdav?: CloudWebdavConfig;
  autoPush?: boolean;
  books?: Record<string, CloudBookSyncState>;
}

export type CloudBackupEntry = BackupEntry;

export interface CloudRemoteState {
  dirName: string | null;
  backups: CloudBackupEntry[];
}

export interface CloudRemoteBook {
  dirName: string;
  name: string | null;
  projectId: string | null;
  localExists: boolean;
  backups: CloudBackupEntry[];
}

export interface CloudRemoteBooksResult {
  books: CloudRemoteBook[];
}

export interface CloudImportBookResult {
  imported: true;
  id: string;
  path: string;
  name: string;
  fileName: string;
  size: number;
}

export interface CloudPullResult {
  pulled: CloudBackupEntry;
  snapshot: { fileName: string; createdAt: string };
}

export interface CloudPushResult {
  pushed: CloudBackupEntry;
  remote: { dirName: string; headFileName: string };
  pruned: string[];
  snapshot?: { fileName: string };
}

export interface CloudLocalState {
  lastPushedFileName: string | null;
  lastSyncAt: string | null;
  dirty: boolean;
  latestBackupFileName: string | null;
  backupStale: boolean;
  lastAutoPushError?: CloudAutoPushError;
}

export type CloudSyncState =
  | "unconfigured"
  | "no-project"
  | "unreachable"
  | "synced"
  | "local-ahead"
  | "remote-ahead"
  | "conflict";
export interface CloudStatus {
  configured: boolean;
  url: string | null;
  username: string | null;
  device: string;
  deviceConfigured: boolean;
  autoPush: boolean;
  projectId: string | null;
  remote: CloudRemoteState | null;
  local: CloudLocalState | null;
  state: CloudSyncState;
  errorCode?: string;
}

export interface CloudConfigPutResult {
  saved: true;
}

export interface CloudTestResult {
  connected: true;
  baseUrl: string;
  created: boolean;
  leftoverWriteTestFile?: boolean;
}
