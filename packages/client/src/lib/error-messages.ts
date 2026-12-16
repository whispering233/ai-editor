import { ApiError, CLIENT_NETWORK_ERROR } from "./api";

export const NETWORK_ERROR_TEXT = "无法连接服务，请确认 ai-editor 服务已启动";

export const NETWORK_ERROR_SENTENCE = `${NETWORK_ERROR_TEXT}。`;

export function loadErrorText(code: string | null, fallback: string, sentence = false): string {
  if (code !== CLIENT_NETWORK_ERROR) return fallback;
  return sentence ? NETWORK_ERROR_SENTENCE : NETWORK_ERROR_TEXT;
}

export function describeOpenError(code: string | null): string {
  switch (code) {
    case "INVALID_PROJECT_PATH":
      return "路径无效：请使用绝对路径，且目标目录须已含 project.json（不是项目目录）";
    case "PROJECT_ALREADY_EXISTS":
      return "该目录已是项目，请直接打开（书架列表或「打开其他路径」）";
    case "PROJECT_VERSION_NEWER":
      return "该项目由更高版本的 ai-editor 创建，请升级程序后再打开（避免降级导致数据丢失）";
    case "NO_PROJECT_OPEN":
      return "";
    case "CLIENT_NETWORK_ERROR":
      return NETWORK_ERROR_TEXT;
    default:
      return "操作失败，请稍后重试";
  }
}

export function describeImportError(code: string | null, message: string): string {
  switch (code) {
    case "PROJECT_ALREADY_EXISTS":
      return "同名书籍已存在，请换一个书名";
    case "SCHEMA_VERSION_MISMATCH":
    case "VALIDATION_ERROR":
      return message;
    case "NO_PROJECT_OPEN":
      return "";
    case "CLIENT_NETWORK_ERROR":
      return NETWORK_ERROR_TEXT;
    default:
      return "导入失败，请稍后重试";
  }
}

export function describeExportError(code: string | null, message: string): string {
  switch (code) {
    case "CLIENT_NETWORK_ERROR":
      return NETWORK_ERROR_TEXT;
    default:
      return message;
  }
}

export function describeDeleteBookError(code: string | null, message: string): string {
  switch (code) {
    case "INVALID_PROJECT_PATH":
      return "该书已不在书架目录里（可能已被删除或被移动），请刷新书架";
    case "CLIENT_NETWORK_ERROR":
      return NETWORK_ERROR_TEXT;
    case "CLOUD_CONFLICT":
    case "CLOUD_BACKUP_TOO_LARGE":
    case "CLOUD_AUTH_FAILED":
    case "CLOUD_UNREACHABLE":
    case "CLOUD_QUOTA_EXCEEDED":
      return `${message === "" ? "删除前的云端推送未成功" : message}——本机未删除任何东西`;
    default:
      return message === "" ? "删除失败，请稍后重试" : message;
  }
}

export function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export function errorCodeOf(err: unknown): ApiError["code"] {
  return err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR;
}

export function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message !== "" ? err.message : fallback;
}
