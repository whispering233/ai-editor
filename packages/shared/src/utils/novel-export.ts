import type { DeductionTreeLike } from "./deduction.js";
import { sanitizeDocumentFileName } from "./file-name.js";
import type {
  OutlineChapterNumber,
  OutlineVolumeNumber,
  VisibleOutlineNumbering,
} from "./outline-numbering.js";

export const NOVEL_TXT_LAYOUTS = ["preserve", "webnovel"] as const;

export type NovelTxtLayout = (typeof NOVEL_TXT_LAYOUTS)[number];

export type NovelExportEntry =
  | { kind: "dir"; path: string }
  | {
      kind: "chapter";
      path: string;
      chapterId: string;
      chapterLabel: string;
      chapterTitle: string;
    };

function labeledSegment(label: string, name: string): string {
  const trimmed = name.trim();
  return trimmed === "" ? label : `${label} ${sanitizeDocumentFileName(trimmed)}`;
}

export function novelHeading(label: string, title: string): string {
  const trimmed = title.trim();
  return trimmed === "" ? label : `${label} ${trimmed}`;
}

export type NovelExportOutlineItem =
  | { kind: "chapter"; chapter: OutlineChapterNumber }
  | { kind: "volume"; volume: OutlineVolumeNumber; chapters: OutlineChapterNumber[] };

export function listExportOutlineItems(
  numbering: VisibleOutlineNumbering,
  outline: DeductionTreeLike | null,
  keepChapterIds?: ReadonlySet<string>,
): NovelExportOutlineItem[] {
  const volumes = new Map<string, OutlineVolumeNumber>(numbering.volumes.map((v) => [v.volumeId, v]));
  const chapters = new Map<string, OutlineChapterNumber>(numbering.chapters.map((c) => [c.chapterId, c]));
  const chaptersOfVolume = new Map<string, OutlineChapterNumber[]>();
  for (const chapter of numbering.chapters) {
    const list = chaptersOfVolume.get(chapter.volumeId);
    if (list === undefined) chaptersOfVolume.set(chapter.volumeId, [chapter]);
    else list.push(chapter);
  }
  const kept = (chapter: OutlineChapterNumber): boolean =>
    keepChapterIds === undefined || keepChapterIds.has(chapter.chapterId);
  const items: NovelExportOutlineItem[] = [];
  for (const node of outline?.children ?? []) {
    if (node.deleted === true) continue;
    if (node.type === "chapter") {
      const chapter = chapters.get(node.id);
      if (chapter !== undefined && kept(chapter)) items.push({ kind: "chapter", chapter });
      continue;
    }
    if (node.type !== "volume") continue;
    const volume = volumes.get(node.id);
    if (volume === undefined) continue;
    const volumeChapters = (chaptersOfVolume.get(volume.volumeId) ?? []).filter(kept);
    if (volumeChapters.length === 0 && keepChapterIds !== undefined) continue;
    items.push({ kind: "volume", volume, chapters: volumeChapters });
  }
  return items;
}

export function buildNovelExportEntries(
  bookName: string,
  numbering: VisibleOutlineNumbering,
  outline: DeductionTreeLike | null,
  keepChapterIds?: ReadonlySet<string>,
): NovelExportEntry[] {
  const bookDir = sanitizeDocumentFileName(bookName);
  const chapterEntry = (chapter: OutlineChapterNumber, dir: string | null): NovelExportEntry => ({
    kind: "chapter",
    path: `${dir === null ? bookDir : `${bookDir}/${dir}`}/${labeledSegment(
      chapter.chapterLabel,
      chapter.chapterTitle,
    )}.md`,
    chapterId: chapter.chapterId,
    chapterLabel: chapter.chapterLabel,
    chapterTitle: chapter.chapterTitle,
  });
  const entries: NovelExportEntry[] = [];
  for (const item of listExportOutlineItems(numbering, outline, keepChapterIds)) {
    if (item.kind === "chapter") {
      entries.push(chapterEntry(item.chapter, null));
      continue;
    }
    const volumeDir = labeledSegment(item.volume.volumeLabel, item.volume.volumeTitle);
    if (item.chapters.length === 0) {
      entries.push({ kind: "dir", path: `${bookDir}/${volumeDir}/` });
      continue;
    }
    for (const chapter of item.chapters) entries.push(chapterEntry(chapter, volumeDir));
  }
  return entries;
}

export function buildNovelChapterMarkdown(
  chapterLabel: string,
  chapterTitle: string,
  text: string,
): string {
  const title = chapterTitle.trim();
  const heading = title === "" ? `# ${chapterLabel}` : `# ${chapterLabel} ${title}`;
  return text.trim() === "" ? heading : `${heading}\n\n${text}`;
}

export function novelExportZipFileName(bookName: string): string {
  return `${sanitizeDocumentFileName(bookName)}-小说文档.zip`;
}

export type NovelTxtBlock =
  | { kind: "volume"; label: string }
  | { kind: "chapter"; label: string; text: string;  firstOfVolume?: boolean };

export function novelChapterBlock(
  chapter: OutlineChapterNumber,
  chapterTexts: ReadonlyMap<string, string>,
): Extract<NovelTxtBlock, { kind: "chapter" }> {
  return {
    kind: "chapter",
    label: novelHeading(chapter.chapterLabel, chapter.chapterTitle),
    text: chapterTexts.get(chapter.chapterId) ?? "",
  };
}

export function textLines(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => line.trim() !== "");
}

export function buildNovelTxtBlocks(
  numbering: VisibleOutlineNumbering,
  outline: DeductionTreeLike | null,
  chapterTexts: ReadonlyMap<string, string>,
  keepChapterIds?: ReadonlySet<string>,
): NovelTxtBlock[] {
  const blocks: NovelTxtBlock[] = [];
  for (const item of listExportOutlineItems(numbering, outline, keepChapterIds)) {
    if (item.kind === "chapter") {
      blocks.push(novelChapterBlock(item.chapter, chapterTexts));
      continue;
    }
    if (item.chapters.length === 0) continue;
    blocks.push({ kind: "volume", label: novelHeading(item.volume.volumeLabel, item.volume.volumeTitle) });
    for (const chapter of item.chapters) blocks.push(novelChapterBlock(chapter, chapterTexts));
  }
  return blocks;
}

const FENCE_LINE = /^\s*(```|~~~)/;

const NON_PARAGRAPH_LINE = /^(#|-\s|\d+[.)]\s|>\s?|\||!\[|---)/;

function formatWebnovel(text: string): string {
  const out: string[] = [];
  let previous: "paragraph" | "block" | null = null;
  let gap = false;
  let inFence = false;
  const blankLine = () => {
    if (out.length > 0 && out[out.length - 1] !== "") out.push("");
  };
  for (const raw of text.split(/\r\n|\r|\n/)) {
    if (inFence) {
      out.push(raw);
      if (FENCE_LINE.test(raw)) {
        inFence = false;
        previous = "block";
        gap = false;
      }
      continue;
    }
    const line = raw.trimEnd();
    const head = line.trimStart();
    if (head === "") {
      gap = true;
      continue;
    }
    if (FENCE_LINE.test(line)) {
      if (previous === "paragraph" || (previous === "block" && gap)) blankLine();
      out.push(line);
      inFence = true;
      previous = "block";
      gap = false;
      continue;
    }
    if (NON_PARAGRAPH_LINE.test(head)) {
      if (previous === "paragraph" || (previous === "block" && gap)) blankLine();
      out.push(line);
      previous = "block";
      gap = false;
      continue;
    }
    if (previous === "block") blankLine();
    out.push(`　　${head}`);
    previous = "paragraph";
    gap = false;
  }
  return out.join("\n");
}

function toCrlf(text: string): string {
  return text.replace(/\r\n|\r|\n/g, "\r\n");
}

export function buildNovelTxt(
  blocks: readonly NovelTxtBlock[],
  layout: NovelTxtLayout,
): string {
  const units: string[] = [];
  for (const block of blocks) {
    if (block.kind === "volume") {
      units.push(block.label.trim());
      continue;
    }
    const body =
      block.text.trim() === ""
        ? ""
        : layout === "webnovel"
          ? formatWebnovel(block.text)
          : block.text.trimEnd();
    units.push(body === "" ? block.label.trim() : `${block.label.trim()}\n\n${body}`);
  }
  if (units.length === 0) return "";
  return `${toCrlf(units.join("\n\n")).replace(/(?:\r\n)+$/, "")}\r\n`;
}

export function novelTxtFileName(bookName: string, layout: NovelTxtLayout): string {
  const base = sanitizeDocumentFileName(bookName);
  return layout === "webnovel" ? `${base}-网文.txt` : `${base}.txt`;
}
