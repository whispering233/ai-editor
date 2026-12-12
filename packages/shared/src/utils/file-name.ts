export const MAX_DOCUMENT_FILE_NAME_CHARS = 100;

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

export function attachmentDisposition(fileName: string, asciiFallback: string): string {
  const fallback = asciiFallback.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
