import type { CloudRemoteBook } from "@whispering233/ai-editor-shared";
import { formatBackupTime, formatBytes } from "./backup";
import { NETWORK_ERROR_TEXT } from "./error-messages";

export type CloudRemoteBookRowState = "importable" | "already-local" | "no-backup";

export function cloudRemoteBookRowState(
  book: Pick<CloudRemoteBook, "localExists" | "backups">,
): CloudRemoteBookRowState {
  if (book.localExists) return "already-local";
  if (book.backups.length === 0) return "no-backup";
  return "importable";
}

export const CLOUD_REMOTE_ROW_LABELS: Record<
  Exclude<CloudRemoteBookRowState, "importable">,
  string
> = {
  "already-local": "本机已有",
  "no-backup": "无备份",
};

export function cloudRemoteBookTitle(book: Pick<CloudRemoteBook, "name" | "dirName">): string {
  return book.name ?? book.dirName;
}

export function describeCloudBookMeta(book: Pick<CloudRemoteBook, "backups">): string | null {
  const head = book.backups[0];
  if (head === undefined) return null;
  return `${formatBackupTime(head.createdAt)} · ${book.backups.length} 份 · ${formatBytes(head.size)}`;
}

export function describeCloudImportError(code: string | null, message: string): string {
  switch (code) {
    case "CLOUD_NOT_CONFIGURED":
      return "还没有配置云端账号——去「设置 → 备份 → 云端备份」填好地址与账号再回来";
    case "PROJECT_ALREADY_EXISTS":
      return "本机已有这本书，打开后同步即可";
    case "CLIENT_NETWORK_ERROR":
      return NETWORK_ERROR_TEXT;
    default:
      return message !== "" ? message : "从云端恢复失败，请稍后重试";
  }
}
