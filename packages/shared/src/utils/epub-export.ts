// EPUB 3 导出：包条目组装（纯函数）。语义与边界见 `docs/design/100-epub-export.md`；
// 端点契约见 `docs/api/10-api-project.md`「GET /api/v1/project/export-novel-epub」。
//
// **不 import fflate / zod / Node 内置**：本模块只产出 `{path, content, store?}` 文本条目，
// zip 由服务端（`fflate` 的 `zipSync`）完成——shared 会进客户端包，压缩实现不在这里。
// **编号不重算**：卷号 / 章号 / 卷归属一律取 `numberVisibleOutline`（`outline-numbering.ts`）。

import type { DeductionTreeLike } from "./deduction.js";
import { sanitizeDocumentFileName } from "./file-name.js";
import { escapeXml, toW3cDateStamp } from "./xml.js";
import type {
  OutlineChapterNumber,
  OutlineVolumeNumber,
  VisibleOutlineNumbering,
} from "./outline-numbering.js";

/** EPUB 包内条目（`store` = zip 不压缩；唯一使用者 = `mimetype`，OCF 硬要求） */
export interface EpubEntry {
  path: string;
  content: string;
  store?: boolean;
}

export interface EpubBuildInput {
  /** 书名（`dc:title` 原样转义；下载文件名另走 `novelEpubFileName`） */
  bookName: string;
  /** 项目 id（`urn:ai-editor:<id>`，稳定唯一） */
  projectId: string;
  /** 项目语言（BCP47 主语言子标签：`zh` / `en`），同时写进 `dc:language` 与 `xml:lang` */
  language: string;
  /** 项目 `updated_at`（ISO，可带毫秒；写进 `dcterms:modified` 前截到秒） */
  updatedAt: string;
  numbering: VisibleOutlineNumbering;
  outline: DeductionTreeLike | null;
  /** chapterId → `content_text`；缺省 = 空正文 */
  chapterTexts: ReadonlyMap<string, string>;
  /**
   * 章区间（缺省 = 全书）：只导出这些章，**编号仍取 `numbering`（全书编号，不重编）**。
   * 区间内没有章的卷在目录里整体省略（不得留下只有卷名的空条目）。
   */
  keepChapterIds?: ReadonlySet<string>;
}

/** EPUB 的固定媒体类型（zip 首条目内容，无换行、无 BOM） */
export const EPUB_MEDIA_TYPE = "application/epub+zip";

/** EPUB 3 的修改时间：`CCYY-MM-DDThh:mm:ssZ`（秒级 UTC，无毫秒）；坏值回落 epoch，不抛错 */
export function epubModifiedStamp(value: string): string {
  return toW3cDateStamp(value);
}

/** 下载文件名：`{sanitize(书名)}.epub` */
export function novelEpubFileName(bookName: string): string {
  return `${sanitizeDocumentFileName(bookName)}.epub`;
}

/** 标题行：`label` + trim 后的名字；名字为空 → 只留 label（与 markdown 导出同口径） */
function labeled(label: string, title: string): string {
  const trimmed = title.trim();
  return trimmed === "" ? label : `${label} ${trimmed}`;
}

/** `content_text` → 段落：换行归一后按行切，`trim()` 为空的行丢弃，其余保留原样 */
function paragraphsOf(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => line.trim() !== "");
}

/** 章文件名：`chapter-{章序补零}.xhtml`（3 位，超过自然增长；阅读序由 spine 决定） */
function chapterFileName(index: number): string {
  return `chapter-${String(index + 1).padStart(3, "0")}.xhtml`;
}

/** 章 → 文件名 / 条目 id（同一份编号结果，只派生一次） */
function chapterFiles(numbering: VisibleOutlineNumbering): Map<string, string> {
  const files = new Map<string, string>();
  numbering.chapters.forEach((chapter, index) => files.set(chapter.chapterId, chapterFileName(index)));
  return files;
}

/** 章文件查找（内部不变式：map 由同一 numbering 构建，缺失即编程错误） */
function fileOf(files: ReadonlyMap<string, string>, chapterId: string): string {
  const file = files.get(chapterId);
  if (file === undefined) throw new Error(`EPUB 章文件未生成: ${chapterId}`);
  return file;
}

/** 章 XHTML（XHTML5；`epub:type="chapter"` 的命名空间由调用方在 `<html>` 上声明） */
export function buildChapterXhtml(input: {
  language: string;
  label: string;
  title: string;
  text: string;
}): string {
  const heading = escapeXml(labeled(input.label, input.title));
  const paragraphs = paragraphsOf(input.text)
    .map((line) => `<p>${escapeXml(line)}</p>`)
    .join("");
  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<!DOCTYPE html>`,
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(input.language)}">`,
    `<head><meta charset="utf-8"/><title>${heading}</title><link rel="stylesheet" href="../styles/book.css"/></head>`,
    `<body><section epub:type="chapter"><h1>${heading}</h1>${paragraphs}</section></body>`,
    `</html>`,
    ``,
  ].join("\n");
}

/** `META-INF/container.xml`（OCF：指向 OPF，命名空间不可省） */
export function buildContainerXml(): string {
  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">`,
    `  <rootfiles>`,
    `    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>`,
    `  </rootfiles>`,
    `</container>`,
    ``,
  ].join("\n");
}

/** `OEBPS/content.opf`：metadata（title / language / identifier / dcterms:modified）+ manifest + spine */
export function buildContentOpf(input: {
  bookName: string;
  projectId: string;
  language: string;
  updatedAt: string;
  numbering: VisibleOutlineNumbering;
  /** 章区间（缺省 = 全书）：只列这些章（编号不变） */
  keepChapterIds?: ReadonlySet<string>;
}): string {
  const files = chapterFiles(input.numbering);
  const manifest = [
    `    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `    <item id="css" href="styles/book.css" media-type="text/css"/>`,
    ...input.numbering.chapters.map((chapter) => {
      const file = fileOf(files, chapter.chapterId);
      const id = file.replace(/\.xhtml$/, "");
      return `    <item id="${id}" href="text/${file}" media-type="application/xhtml+xml"/>`;
    }),
  ].join("\n");
  const spine = input.numbering.chapters
    .map((chapter) => `    <itemref idref="${fileOf(files, chapter.chapterId).replace(/\.xhtml$/, "")}"/>`)
    .join("\n");
  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${escapeXml(input.language)}">`,
    `  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">`,
    `    <dc:title>${escapeXml(input.bookName)}</dc:title>`,
    `    <dc:language>${escapeXml(input.language)}</dc:language>`,
    `    <dc:identifier id="bookid">urn:ai-editor:${escapeXml(input.projectId)}</dc:identifier>`,
    `    <meta property="dcterms:modified">${epubModifiedStamp(input.updatedAt)}</meta>`,
    `  </metadata>`,
    `  <manifest>`,
    manifest,
    `  </manifest>`,
    `  <spine>`,
    spine,
    `  </spine>`,
    `</package>`,
    ``,
  ].join("\n");
}

/** `OEBPS/nav.xhtml`：TOC 两级（卷 → 章；直挂 root 的章在顶层；空卷只留卷名） */
export function buildNavXhtml(input: {
  language: string;
  numbering: VisibleOutlineNumbering;
  outline: DeductionTreeLike | null;
  /** 章区间（缺省 = 全书）：区间内没有章的卷整体省略（不退化成只有卷名的空条目） */
  keepChapterIds?: ReadonlySet<string>;
}): string {
  const files = chapterFiles(input.numbering);
  const volumes = new Map<string, OutlineVolumeNumber>(
    input.numbering.volumes.map((volume) => [volume.volumeId, volume]),
  );
  const chapters = new Map<string, OutlineChapterNumber>(
    input.numbering.chapters.map((chapter) => [chapter.chapterId, chapter]),
  );
  const chaptersOfVolume = new Map<string, OutlineChapterNumber[]>();
  for (const chapter of input.numbering.chapters) {
    const list = chaptersOfVolume.get(chapter.volumeId);
    if (list === undefined) chaptersOfVolume.set(chapter.volumeId, [chapter]);
    else list.push(chapter);
  }
  const chapterItem = (chapter: OutlineChapterNumber): string =>
    `<li><a href="text/${fileOf(files, chapter.chapterId)}">${escapeXml(
      labeled(chapter.chapterLabel, chapter.chapterTitle),
    )}</a></li>`;

  const items: string[] = [];
  for (const node of input.outline?.children ?? []) {
    if (node.deleted === true) continue;
    if (node.type === "chapter") {
      const chapter = chapters.get(node.id);
      if (chapter !== undefined) items.push(chapterItem(chapter));
      continue;
    }
    if (node.type !== "volume") continue;
    const volume = volumes.get(node.id);
    if (volume === undefined) continue;
    const children = chaptersOfVolume.get(volume.volumeId) ?? [];
    const label = escapeXml(labeled(volume.volumeLabel, volume.volumeTitle));
    // 全书模式：空卷也留一行卷名；区间模式：区间内没有章的卷不出现
    if (children.length === 0 && input.keepChapterIds !== undefined) continue;
    items.push(
      children.length === 0
        ? `<li><span>${label}</span></li>`
        : `<li><span>${label}</span><ol>${children.map(chapterItem).join("")}</ol></li>`,
    );
  }

  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<!DOCTYPE html>`,
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(input.language)}">`,
    `<head><meta charset="utf-8"/><title>目录</title></head>`,
    `<body><nav epub:type="toc" id="toc"><h1>目录</h1><ol>${items.join("")}</ol></nav></body>`,
    `</html>`,
    ``,
  ].join("\n");
}

/** 极简阅读样式（不随书定制；EPUB 只为可读性，不做排版编辑器） */
export const EPUB_BOOK_CSS = `body { margin: 1.5em; line-height: 1.75; }
h1 { margin: 1.2em 0; font-size: 1.4em; text-align: center; }
p { margin: 0.4em 0; text-indent: 2em; }
`;

/**
 * 组装完整 EPUB 3 条目序列（顺序固定）：
 * `mimetype`（stored）→ `META-INF/container.xml` → `OEBPS/content.opf` → `OEBPS/nav.xhtml`
 * → `OEBPS/styles/book.css` → 每可见章一个 `OEBPS/text/chapter-NNN.xhtml`。
 */
export function buildEpubEntries(input: EpubBuildInput): EpubEntry[] {
  // 章区间：只在**取数层**过滤；`numbering` 仍是全书编号（章号不重编），卷号也不变
  const kept =
    input.keepChapterIds === undefined
      ? input.numbering
      : {
          ...input.numbering,
          chapters: input.numbering.chapters.filter((chapter) => input.keepChapterIds!.has(chapter.chapterId)),
        };
  const files = chapterFiles(kept);
  return [
    { path: "mimetype", content: EPUB_MEDIA_TYPE, store: true },
    { path: "META-INF/container.xml", content: buildContainerXml() },
    {
      path: "OEBPS/content.opf",
      content: buildContentOpf({
        bookName: input.bookName,
        projectId: input.projectId,
        language: input.language,
        updatedAt: input.updatedAt,
        numbering: kept,
        ...(input.keepChapterIds === undefined ? {} : { keepChapterIds: input.keepChapterIds }),
      }),
    },
    {
      path: "OEBPS/nav.xhtml",
      content: buildNavXhtml({
        language: input.language,
        numbering: kept,
        outline: input.outline,
        ...(input.keepChapterIds === undefined ? {} : { keepChapterIds: input.keepChapterIds }),
      }),
    },
    { path: "OEBPS/styles/book.css", content: EPUB_BOOK_CSS },
    ...kept.chapters.map((chapter) => ({
      path: `OEBPS/text/${fileOf(files, chapter.chapterId)}`,
      content: buildChapterXhtml({
        language: input.language,
        label: chapter.chapterLabel,
        title: chapter.chapterTitle,
        text: input.chapterTexts.get(chapter.chapterId) ?? "",
      }),
    })),
  ];
}
