// 阅读页纯函数（契约 = docs/ui/DESIGN.md `reading-page`）：
// - `readingBlocks`：服务端 `content_text`（Markdown 投影）→ 标题 / 段落两种展示块
//   （正文事实仍以块 JSON 为准；这里只做**展示**切分，不回写、不反推结构）；
// - `buildReadingToc`：大纲 → 目录（可见卷 / 章；编号与写作页同一份 `numberVisibleOutline`）；
// - `readingViewState`：加载 / 错误 / 空章 / 正文四态判定（**404 ≠ 空章**）。
import type { OutlineTree } from "@whispering233/ai-editor-shared";
import { numberVisibleOutline } from "@whispering233/ai-editor-shared";

export type ReadingBlock =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string };

/** 标题行前缀（`blocksToPlainMd` 的投影形态：`#`～`######` + 空格） */
const HEADING_LINE = /^(#{1,6})[ \t]+(.+)$/;

/** `content_text` → 展示块：`\r\n` 归一、纯空白行丢弃、标题去 `#` 标记；行内标记按原文保留 */
export function readingBlocks(text: string): ReadingBlock[] {
  const blocks: ReadingBlock[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    // 只有 `#` 没有文字的退化行不入块（不渲染空标题、也不当普通段落显示）
    if (/^#{1,6}$/.test(line)) continue;
    const heading = HEADING_LINE.exec(line);
    if (heading === null) {
      blocks.push({ kind: "paragraph", text: line });
      continue;
    }
    const body = heading[2].trim();
    // 只有 `###` 没有文字的退化行不入块（不渲染空标题）
    if (body !== "") blocks.push({ kind: "heading", level: heading[1].length, text: body });
  }
  return blocks;
}

export interface ReadingTocChapter {
  id: string;
  title: string;
  /** 章编号徽标（`第M章`，跨卷连续） */
  label: string;
}

export interface ReadingTocVolume {
  id: string;
  title: string;
  /** 卷编号徽标（`第N卷`） */
  label: string;
  chapters: ReadingTocChapter[];
}

export interface ReadingToc {
  /** 直挂 root 的存量章（无卷号；目录显示在最前） */
  rootChapters: ReadingTocChapter[];
  volumes: ReadingTocVolume[];
  /** 阅读顺序的全部可见章（首个可见章 = 无 id 落点；前后章仍用 `chapterNeighbors`） */
  chapters: ReadingTocChapter[];
}

/** 大纲 → 目录（只收可见卷 / 章；软删由 shared 编号口径统一跳过） */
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

/**
 * 正文区四态：错误优先（404 / 坏 id 显示错误条，**不降级成空章文案**）、加载中、空章、正文。
 * `text === ""`（200）才是空章；`text === null` 且无错误 = 尚未拿到响应 ⇒ 加载中。
 */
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
