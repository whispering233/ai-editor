// 正文导入导出通用件（卡 12.6；2026-11 补单章 TXT）：纯函数 + 极薄 DOM 封装（导出 md / 块 JSON / 纯文本 TXT，导入 md / 块 JSON）。
// 契约：docs/api/110-api-manuscript.md「导入导出（无端点）」——**纯客户端、不新增端点**；
// 浏览器形态与桌面形态同一套实现（`<input type="file">` 读文本 + `Blob` + `<a download>`），不加 preload 能力。
//
// 分层：本文件**不 import 任何 @blocknote 模块**——「块 JSON ↔ markdown」只能由持有编辑器实例的一侧做
// （components/blocknote/document-editor.tsx 的 `DocumentEditorApi`），以函数参数传进来；
// 本文件只负责文件名拼接（sanitize 实现 = shared `utils/file-name.ts`，客户端导入导出与小说文档导出共用）、
// 有损判定与提示文案，故 node 环境可测（仓内无 jsdom，编辑器本体不参与单测）。对话框/下载的**渲染**部分
// （confirm 弹层、真实文件对话框）由页面接线 + 浏览器走查承担。
import type { NovelTxtLayout } from "@whispering233/ai-editor-shared";
import {
  blocksToPlainMd,
  buildNovelTxt,
  isBlockArray,
  novelTxtFileName,
  sanitizeDocumentFileName,
} from "@whispering233/ai-editor-shared";

/** 导出/导入载荷（文件名 + 文本） */
export interface DocumentFile {
  fileName: string;
  body: string;
}

/** 块 JSON → 正文字数投影（与 `content_text` 同源）；空串 / 坏 JSON / 非块数组 → 空文本，不抛 */
export function documentJsonToPlainText(content: string): string {
  try {
    return blocksToPlainMd(JSON.parse(content));
  } catch {
    return "";
  }
}

/** 导出块 JSON（**无损**：原样导出，可再导入）；空串 = 空文档 → `"[]"`（空串不是合法 JSON，导回去会报错） */
export function exportDocumentJson(content: string, title: string): DocumentFile {
  return {
    fileName: `${sanitizeDocumentFileName(title)}.json`,
    body: content.trim() === "" ? "[]" : content,
  };
}

/** markdown 导出的有损清单（导出前必须提示用户；docs/api/110-api-manuscript.md「导出」条款） */
export const MARKDOWN_LOSSY_NOTICE = "颜色、对齐、块嵌套与媒体不会写入 md";

/**
 * 导出 markdown（**有损**：颜色/对齐/块嵌套/媒体在 md 中无对应表达——调用点必须先让用户确认）。
 * `blocksToMarkdown` = 持有编辑器实例的一侧提供的「块 JSON → md」（本文件不 import @blocknote/core）。
 */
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

/**
 * 单章 TXT 的标题行（**显示标签，不是文件名**）：`第M章 章名` → 章名空只留 `第M章` →
 * 编号取不到只用章名 → 都空 `正文`。章名 trim 后为空按空处理（标题行用原始章名，不走 sanitize）。
 */
export function chapterTxtLabel(chapterLabel: string | null, chapterTitle: string | null): string {
  const label = chapterLabel?.trim() ?? "";
  const title = chapterTitle?.trim() ?? "";
  if (label !== "" && title !== "") return `${label} ${title}`;
  if (label !== "") return label;
  return title !== "" ? title : "正文";
}

/**
 * 导出纯文本（TXT，**有损**：只留正文文本投影，块结构与样式不保留）；排版 / CRLF / 尾换行与下载文件名
 * 一律复用整本 TXT 的 shared 纯函数（`buildNovelTxt` / `novelTxtFileName`），不在客户端复刻。
 * 正文 = 块 JSON → `blocksToPlainMd`（与 `content_text` 同源投影）；`content` 不是合法 JSON → 空文本
 * （不抛：导出成只有标题行的文件）。
 */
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

/** 导入浅校验：文本 → 原样块数组 JSON；解析失败 / 非块数组（`isBlockArray` 口径）→ null（调用点报可见错误） */
export function parseDocumentJson(text: string): string | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isBlockArray(parsed) ? text : null;
  } catch {
    return null;
  }
}

/** markdown 往返比对结果 */
export interface MarkdownImportCheck {
  /** true = 解析回来的内容与原文不一致（编辑器不支持的结构，导入会丢） */
  lossy: boolean;
  /** 差异条数（归一化后逐行比对；确认文案「含 N 处…」用） */
  unsupportedCount: number;
}

/**
 * markdown 归一化（**刻意只做三件**，避免把有损差异洗成「无差异」）：
 * CRLF→LF、逐行去行尾空白、连续空行折叠为一行（含文件首尾的空行——末尾换行差异不算有损）。
 */
function normalizeMarkdown(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (line === "" && lines[lines.length - 1] === "") continue; // 连续空行折叠
    lines.push(line);
  }
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * md 导入有损判定：原文 vs 编辑器解析后再回写（round-trip）的 md。
 * 不相等 ⇒ 存在无法导入的结构（颜色/对齐/嵌套/媒体等），**必须提示用户确认，不静默丢弃**。
 */
export function markdownImportCheck(originalText: string, roundTripped: string): MarkdownImportCheck {
  const before = normalizeMarkdown(originalText);
  const after = normalizeMarkdown(roundTripped);
  let unsupportedCount = Math.abs(before.length - after.length);
  for (let i = 0; i < Math.min(before.length, after.length); i += 1) {
    if (before[i] !== after[i]) unsupportedCount += 1;
  }
  return { lossy: unsupportedCount > 0, unsupportedCount };
}

/** 导入 md 的有损确认文案（「含 N 处编辑器不支持的结构，继续将丢弃这些」） */
export function markdownImportConfirmMessage(unsupportedCount: number): string {
  return `含 ${unsupportedCount} 处编辑器不支持的结构，继续将丢弃这些`;
}

/** 导入落地动作（页面按 action 分派：直接覆盖 / 先弹确认 / 报可见错误） */
export type DocumentImportPlan =
  | { action: "apply"; content: string }
  | { action: "confirm-lossy"; content: string; unsupportedCount: number }
  | { action: "error"; message: string };

/**
 * 导入分派：`.json`（不分大小写）→ 块 JSON 浅校验；其余（.md / .txt / 无扩展名）→ markdown 往返比对。
 * 返回 plan 而不直接落地：**有损时必须由用户确认**，页面据 action 决定是否弹确认框。
 */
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

/** 下载文本文件（Blob + 临时 `<a download>`）；只在浏览器环境调用（桌面形态同一套，无原生能力） */
export function downloadTextFile({ fileName, body }: DocumentFile): void {
  const url = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 下一帧 revoke：下载发起前 revoke 会中断下载（同 Dashboard 导出备份的防御）
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * 解码文件字节：**先 UTF-8 严格解码**（`fatal: true` 才会把非法字节序列抛出来），失败回落 GB18030。
 * 为什么回落：用户导入的 `.txt` / `.md` 常是 Windows 下用 GBK / GB18030 存的（中文文本文件的主流旧编码），
 * 只按 UTF-8 解会得到一屏乱码；而 UTF-8 解码失败正是区分两种编码的可靠信号。
 */
export function decodeTextFileBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("gb18030").decode(bytes);
  }
}

/** 读取用户选择的文本文件（`<input type="file">` 的 File → 文本；编码先试 UTF-8 再回落 GB18030） */
export function readTextFile(file: File): Promise<string> {
  return file.arrayBuffer().then(decodeTextFileBytes);
}
