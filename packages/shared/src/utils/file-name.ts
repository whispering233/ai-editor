// 文件名 sanitize（**唯一实现**：正文导入导出、小说文档导出都消费本模块）。
// **不 import zod / 不 import Node 内置**：纯函数，客户端可安全经 shared 根入口打包。

/** 导出文件名基名长度上限（字符；截断后再去首尾点） */
export const MAX_DOCUMENT_FILE_NAME_CHARS = 100;

/**
 * 文件名 sanitize（章标题 → 文件名基名）：
 * 控制字符与 Windows 保留字符 `\ / : * ? " < > |` → 空格；折叠空白、去首尾空白与首尾点（保留内部点，
 * 如「1.2 节」）；截断 `MAX_DOCUMENT_FILE_NAME_CHARS` 字符；空结果 → "未命名"。
 * 规则 = 路径分隔符/保留字符/控制字符 → 空格 + 首尾点去除 + 截断 `MAX_DOCUMENT_FILE_NAME_CHARS`。
 */
export function sanitizeDocumentFileName(name: string): string {
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, MAX_DOCUMENT_FILE_NAME_CHARS)
    .trim();
  return cleaned === "" ? "未命名" : cleaned;
}

/**
 * `Content-Disposition: attachment` 头的唯一生成器（下载端点共用）。
 *
 * RFC 6266 + RFC 5987：ASCII `filename` 只作兜底，真实文件名走 `filename*=UTF-8''...`。
 * `encodeURIComponent` **不转义** `'` `(` `)` `*`，而它们不在 RFC 5987 的 attr-char 内
 * （书名里合法会出现），因此必须补转义；否则头不合法，只是客户端解析器宽容。
 * `asciiFallback` 由调用点给（如 `book.zip`），只做引号 / 反斜杠转义。
 */
export function attachmentDisposition(fileName: string, asciiFallback: string): string {
  const fallback = asciiFallback.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
