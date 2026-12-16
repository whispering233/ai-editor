import { type NovelTxtLayout, blocksToPlainMd, buildNovelTxt, isBlockArray, novelTxtFileName, sanitizeDocumentFileName } from "@whispering233/ai-editor-shared";
import { useUiStore } from "../stores/ui";

export interface DocumentFile {
  fileName: string;
  body: string;
}

export function documentJsonToPlainText(content: string): string {
  try {
    return blocksToPlainMd(JSON.parse(content));
  } catch {
    return "";
  }
}

export function exportDocumentJson(content: string, title: string): DocumentFile {
  return {
    fileName: `${sanitizeDocumentFileName(title)}.json`,
    body: content.trim() === "" ? "[]" : content,
  };
}

export const MARKDOWN_LOSSY_NOTICE = "颜色、对齐、块嵌套与媒体不会写入 md";

export function exportDocumentMarkdown(
  content: string,
  title: string,
  blocksToMarkdown: (content: string) => string,
): DocumentFile {
  return {
    fileName: `${sanitizeDocumentFileName(title)}.md`,
    body: blocksToMarkdown(content),
  };
}

export function chapterTxtLabel(chapterLabel: string | null, chapterTitle: string | null): string {
  const label = chapterLabel?.trim() ?? "";
  const title = chapterTitle?.trim() ?? "";
  if (label !== "" && title !== "") return `${label} ${title}`;
  if (label !== "") return label;
  return title !== "" ? title : "正文";
}

export function exportDocumentTxt(
  content: string,
  title: string,
  chapterLabel: string,
  layout: NovelTxtLayout,
): DocumentFile {
  return {
    fileName: novelTxtFileName(title, layout),
    body: buildNovelTxt(
      [{ kind: "chapter", label: chapterLabel, text: documentJsonToPlainText(content) }],
      layout,
    ),
  };
}

export function parseDocumentJson(text: string): string | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isBlockArray(parsed) ? text : null;
  } catch {
    return null;
  }
}

export interface MarkdownImportCheck {
  lossy: boolean;
  unsupportedCount: number;
}

function normalizeMarkdown(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (line === "" && lines[lines.length - 1] === "") continue;
    lines.push(line);
  }
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function markdownImportCheck(originalText: string, roundTripped: string): MarkdownImportCheck {
  const before = normalizeMarkdown(originalText);
  const after = normalizeMarkdown(roundTripped);
  let unsupportedCount = Math.abs(before.length - after.length);
  for (let i = 0; i < Math.min(before.length, after.length); i += 1) {
    if (before[i] !== after[i]) unsupportedCount += 1;
  }
  return { lossy: unsupportedCount > 0, unsupportedCount };
}

export function markdownImportConfirmMessage(unsupportedCount: number): string {
  return `含 ${unsupportedCount} 处编辑器不支持的结构，继续将丢弃这些`;
}

export type DocumentImportPlan =
  | { action: "apply"; content: string }
  | { action: "confirm-lossy"; content: string; unsupportedCount: number }
  | { action: "error"; message: string };

export function planDocumentImport(
  fileName: string,
  text: string,
  parseMarkdown: (markdown: string) => { content: string; roundTripped: string },
): DocumentImportPlan {
  if (fileName.toLowerCase().endsWith(".json")) {
    const content = parseDocumentJson(text);
    return content === null
      ? { action: "error", message: "文件不是合法的块 JSON（应为块数组）" }
      : { action: "apply", content };
  }
  const parsed = parseMarkdown(text);
  const check = markdownImportCheck(text, parsed.roundTripped);
  return check.lossy
    ? { action: "confirm-lossy", content: parsed.content, unsupportedCount: check.unsupportedCount }
    : { action: "apply", content: parsed.content };
}

export function downloadTextFile({ fileName, body }: DocumentFile): void {
  const url = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}


export function runExportBlocksJson(content: string, title: string): void {
  const file = exportDocumentJson(content, title);
  downloadTextFile(file);
  useUiStore.getState().showToast(`已导出 ${file.fileName}`);
}

export async function runExportMarkdownFlow(
  editorApi: { toMarkdown: (text: string) => string } | null,
  content: string,
  title: string,
): Promise<void> {
  if (editorApi === null) return;
  const ok = await useUiStore.getState().confirm({
    title: "导出 markdown（有损）",
    description: `${MARKDOWN_LOSSY_NOTICE}。需要无损（可再导入）请改用「导出块 JSON」。`,
  });
  if (!ok) return;
  const file = exportDocumentMarkdown(content, title, (text) => editorApi.toMarkdown(text));
  downloadTextFile(file);
  useUiStore.getState().showToast(`已导出 ${file.fileName}（有损）`);
}

export function decodeTextFileBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("gb18030").decode(bytes);
  }
}

export function readTextFile(file: File): Promise<string> {
  return file.arrayBuffer().then(decodeTextFileBytes);
}
