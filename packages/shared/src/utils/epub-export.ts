import type { DeductionTreeLike } from "./deduction.js";
import { sanitizeDocumentFileName } from "./file-name.js";
import { listExportOutlineItems, novelHeading, textLines } from "./novel-export.js";
import { escapeXml, toW3cDateStamp } from "./xml.js";
import type {
  OutlineChapterNumber,
  VisibleOutlineNumbering,
} from "./outline-numbering.js";

export interface EpubEntry {
  path: string;
  content: string;
  store?: boolean;
}

export interface EpubBuildInput {
  bookName: string;
  projectId: string;
  language: string;
  updatedAt: string;
  numbering: VisibleOutlineNumbering;
  outline: DeductionTreeLike | null;
  chapterTexts: ReadonlyMap<string, string>;
  keepChapterIds?: ReadonlySet<string>;
}

export const EPUB_MEDIA_TYPE = "application/epub+zip";

export function epubModifiedStamp(value: string): string {
  return toW3cDateStamp(value);
}

export function novelEpubFileName(bookName: string): string {
  return `${sanitizeDocumentFileName(bookName)}.epub`;
}

function chapterRefs(
  numbering: VisibleOutlineNumbering,
): { chapter: OutlineChapterNumber; file: string; id: string }[] {
  return numbering.chapters.map((chapter, index) => {
    const id = `chapter-${String(index + 1).padStart(3, "0")}`;
    return { chapter, file: `${id}.xhtml`, id };
  });
}

function fileOf(files: ReadonlyMap<string, string>, chapterId: string): string {
  const file = files.get(chapterId);
  if (file === undefined) throw new Error(`EPUB 章文件未生成: ${chapterId}`);
  return file;
}

function filesOf(numbering: VisibleOutlineNumbering): Map<string, string> {
  return new Map(chapterRefs(numbering).map((ref) => [ref.chapter.chapterId, ref.file]));
}

export function buildChapterXhtml(input: {
  language: string;
  label: string;
  title: string;
  text: string;
}): string {
  const heading = escapeXml(novelHeading(input.label, input.title));
  const paragraphs = textLines(input.text)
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

export function buildContentOpf(input: {
  bookName: string;
  projectId: string;
  language: string;
  updatedAt: string;
  numbering: VisibleOutlineNumbering;
  keepChapterIds?: ReadonlySet<string>;
}): string {
  const refs = chapterRefs(input.numbering);
  const manifest = [
    `    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `    <item id="css" href="styles/book.css" media-type="text/css"/>`,
    ...refs.map(
      (ref) => `    <item id="${ref.id}" href="text/${ref.file}" media-type="application/xhtml+xml"/>`,
    ),
  ].join("\n");
  const spine = refs.map((ref) => `    <itemref idref="${ref.id}"/>`).join("\n");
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

export function buildNavXhtml(input: {
  language: string;
  numbering: VisibleOutlineNumbering;
  outline: DeductionTreeLike | null;
  keepChapterIds?: ReadonlySet<string>;
}): string {
  const files = filesOf(input.numbering);
  const chapterItem = (chapter: OutlineChapterNumber): string =>
    `<li><a href="text/${fileOf(files, chapter.chapterId)}">${escapeXml(
      novelHeading(chapter.chapterLabel, chapter.chapterTitle),
    )}</a></li>`;

  const items = listExportOutlineItems(input.numbering, input.outline, input.keepChapterIds).map((item) => {
    if (item.kind === "chapter") return chapterItem(item.chapter);
    const label = escapeXml(novelHeading(item.volume.volumeLabel, item.volume.volumeTitle));
    return item.chapters.length === 0
      ? `<li><span>${label}</span></li>`
      : `<li><span>${label}</span><ol>${item.chapters.map(chapterItem).join("")}</ol></li>`;
  });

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

export const EPUB_BOOK_CSS = `body { margin: 1.5em; line-height: 1.75; }
h1 { margin: 1.2em 0; font-size: 1.4em; text-align: center; }
p { margin: 0.4em 0; text-indent: 2em; }
`;

export function buildEpubEntries(input: EpubBuildInput): EpubEntry[] {
  const kept =
    input.keepChapterIds === undefined
      ? input.numbering
      : {
          ...input.numbering,
          chapters: input.numbering.chapters.filter((chapter) => input.keepChapterIds!.has(chapter.chapterId)),
        };
  const files = filesOf(kept);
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
