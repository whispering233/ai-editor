import { deriveChapterOrder, getChapterNumber, getDocument, getDocumentTexts, readOutlineFile, searchChapterIds } from "@whispering233/ai-editor-db";
import { stripDeletedNodes } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { requireChapterNode } from "../proposal/types.js";
import type { GetChapterTextArgs, SearchManuscriptArgs } from "../schemas/index.js";

export const DEFAULT_TEXT_PAGE_CHARS = 6000;

export const MAX_TEXT_PAGE_CHARS = 7000;

export interface ChapterTextResult {
  chapter_id: string;
  title: string;
  chapter_number: number | null;
  char_count: number;
  offset: number;
  returned_chars: number;
  text: string;
  truncated: boolean;
}

export function runGetChapterText(ctx: ToolContext, args: GetChapterTextArgs): ChapterTextResult {
  const node = requireChapterNode(ctx, args.node_id, "正文");
  const offset = args.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error(`offset 必须为非负整数: ${String(args.offset)}`);
  }
  const maxChars = Math.min(
    MAX_TEXT_PAGE_CHARS,
    Math.max(1, Math.trunc(args.max_chars ?? DEFAULT_TEXT_PAGE_CHARS)),
  );

  const documentText = getDocument(ctx.db, "chapter", node.id)?.content_text ?? "";
  const slice = documentText.slice(offset, offset + maxChars);
  const truncated = offset + slice.length < documentText.length;
  const text = truncated
    ? `${slice}\n\n（已截断，可用 offset=${offset + slice.length} 继续读取）`
    : slice;

  return {
    chapter_id: node.id,
    title: node.title,
    chapter_number: getChapterNumber(ctx.outlineDir, node.id)?.chapterNumber ?? null,
    char_count: documentText.length,
    offset,
    returned_chars: slice.length,
    text,
    truncated,
  };
}

export const MANUSCRIPT_SNIPPET_WINDOW_CHARS = 40;

export const MAX_MANUSCRIPT_SEARCH_HITS = 20;

export interface ManuscriptSearchHit {
  chapterId: string;
  chapterNumber: number;
  title: string;
  snippet: string;
}

export interface SearchManuscriptResult {
  items: ManuscriptSearchHit[];
  total: number;
  truncated?: boolean;
  next_offset?: number;
}

function visibleChaptersInReadingOrder(dir: string): Array<{ id: string; title: string; chapterNumber: number }> {
  const chapterNumbers = new Map(deriveChapterOrder(dir).map((entry) => [entry.chapterId, entry.chapterNumber]));
  const chapters = stripDeletedNodes(readOutlineFile(dir).children).flatMap((child) =>
    child.type === "chapter" ? [child] : (child.children ?? []),
  );
  const out: Array<{ id: string; title: string; chapterNumber: number }> = [];
  for (const chapter of chapters) {
    const chapterNumber = chapterNumbers.get(chapter.id);
    if (chapterNumber === undefined) continue;
    out.push({ id: chapter.id, title: chapter.title, chapterNumber });
  }
  return out;
}

function makeSnippet(text: string, query: string): string {
  const at = Math.max(0, text.toLowerCase().indexOf(query.toLowerCase()));
  const start = Math.max(0, at - MANUSCRIPT_SNIPPET_WINDOW_CHARS);
  const end = Math.min(text.length, at + query.length + MANUSCRIPT_SNIPPET_WINDOW_CHARS);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

export function runSearchManuscript(ctx: ToolContext, args: SearchManuscriptArgs): SearchManuscriptResult {
  const query = args.query.trim();
  if (query === "") {
    throw new Error("query 不能为空（正文检索必须给关键词）");
  }
  const offset = args.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error(`offset 必须为非负整数: ${String(args.offset)}`);
  }

  const matched = new Set(searchChapterIds(ctx.db, query));
  const hits = visibleChaptersInReadingOrder(ctx.outlineDir).filter((chapter) => matched.has(chapter.id));
  const page = hits.slice(offset, offset + MAX_MANUSCRIPT_SEARCH_HITS);
  const texts = getDocumentTexts(ctx.db, "chapter", page.map((chapter) => chapter.id));
  const items = page.map((chapter) => ({
    chapterId: chapter.id,
    chapterNumber: chapter.chapterNumber,
    title: chapter.title,
    snippet: makeSnippet(texts.get(chapter.id) ?? "", query),
  }));
  const nextOffset = offset + items.length;
  return nextOffset < hits.length
    ? { items, total: hits.length, truncated: true, next_offset: nextOffset }
    : { items, total: hits.length };
}
