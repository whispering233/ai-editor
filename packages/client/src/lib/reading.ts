import type { OutlineTree } from "@whispering233/ai-editor-shared";
import { numberVisibleOutline } from "@whispering233/ai-editor-shared";

export type ReadingBlock =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string };

const HEADING_LINE = /^(#{1,6})[ \t]+(.+)$/;

export function readingBlocks(text: string): ReadingBlock[] {
  const blocks: ReadingBlock[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    if (/^#{1,6}$/.test(line)) continue;
    const heading = HEADING_LINE.exec(line);
    if (heading === null) {
      blocks.push({ kind: "paragraph", text: line });
      continue;
    }
    const body = heading[2].trim();
    if (body !== "") blocks.push({ kind: "heading", level: heading[1].length, text: body });
  }
  return blocks;
}

export interface ReadingTocChapter {
  id: string;
  title: string;
  label: string;
}

export interface ReadingTocVolume {
  id: string;
  title: string;
  label: string;
  chapters: ReadingTocChapter[];
}

export interface ReadingToc {
  rootChapters: ReadingTocChapter[];
  volumes: ReadingTocVolume[];
  chapters: ReadingTocChapter[];
}

export function buildReadingToc(tree: OutlineTree | null): ReadingToc {
  const { volumes: volumeNumbers, chapters: chapterNumbers } = numberVisibleOutline(tree);
  const byId = new Map<string, ReadingTocVolume>();
  const volumes = volumeNumbers.map((volume) => {
    const row: ReadingTocVolume = {
      id: volume.volumeId,
      title: volume.volumeTitle,
      label: volume.volumeLabel,
      chapters: [],
    };
    byId.set(row.id, row);
    return row;
  });
  const rootChapters: ReadingTocChapter[] = [];
  const chapters: ReadingTocChapter[] = [];
  for (const chapter of chapterNumbers) {
    const row: ReadingTocChapter = {
      id: chapter.chapterId,
      title: chapter.chapterTitle,
      label: chapter.chapterLabel,
    };
    chapters.push(row);
    if (chapter.volumeId === "") rootChapters.push(row);
    else byId.get(chapter.volumeId)?.chapters.push(row);
  }
  return { rootChapters, volumes, chapters };
}

export type ReadingViewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "empty" }
  | { kind: "content"; blocks: ReadingBlock[] };

export function readingViewState(input: {
  loading: boolean;
  error: string | null;
  text: string | null;
}): ReadingViewState {
  if (input.error !== null) return { kind: "error", message: input.error };
  if (input.loading || input.text === null) return { kind: "loading" };
  const blocks = readingBlocks(input.text);
  return blocks.length === 0 ? { kind: "empty" } : { kind: "content", blocks };
}
