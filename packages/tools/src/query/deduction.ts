import {
  findOutlineNode,
  getDocumentTextLengths,
  getOutlinePathIds,
  readOutlineFile,
  readProjectFile,
} from "@whispering233/ai-editor-db";
import { buildDeductionMarks, orderVisibleChapters } from "@whispering233/ai-editor-shared";
import type { DeductionMarkRole, OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";

export interface DeductionMarkEntry {
  index: number;
  role: DeductionMarkRole;
  node_id: string;
  chapter_number: number;
  path: string[];
  title: string;
  summary?: string;
}

export interface DeductionSpanChapter {
  node_id: string;
  chapter_number: number;
  title: string;
}

export interface DeductionSpan {
  from_index: number;
  to_index: number;
  chapter_count: number;
  written_chapters: number;
  middle: DeductionSpanChapter[];
}

export interface DeductionMarksResult {
  marks: DeductionMarkEntry[];
  spans: DeductionSpan[];
}

function outlinePathTitles(tree: OutlineFileTree, nodeId: string): string[] {
  return getOutlinePathIds(tree, nodeId)
    .slice(1)
    .map((id) => findOutlineNode(tree, id)?.title ?? id);
}

export function runGetDeductionMarks(ctx: ToolContext): DeductionMarksResult {
  const tree = readOutlineFile(ctx.outlineDir);
  const markedIds = readProjectFile(ctx.outlineDir)?.deduction_nodes ?? [];
  const marks = buildDeductionMarks(tree, markedIds);
  if (marks.length === 0) return { marks: [], spans: [] };

  const entries: DeductionMarkEntry[] = marks.map((mark) => {
    const entry: DeductionMarkEntry = {
      index: mark.index,
      role: mark.role,
      node_id: mark.nodeId,
      chapter_number: mark.chapterNumber,
      path: outlinePathTitles(tree, mark.nodeId),
      title: mark.title,
    };
    const summary = findOutlineNode(tree, mark.nodeId)?.summary;
    if (summary !== undefined) entry.summary = summary;
    return entry;
  });

  const visibleChapters = orderVisibleChapters(tree);
  const spans: DeductionSpan[] = [];
  for (let i = 1; i < entries.length; i++) {
    const start = visibleChapters.indexOf(entries[i - 1].node_id) + 1;
    const end = visibleChapters.indexOf(entries[i].node_id);
    const middle: DeductionSpanChapter[] = visibleChapters.slice(start, end).map((id, offset) => ({
      node_id: id,
      chapter_number: start + offset + 1,
      title: findOutlineNode(tree, id)?.title ?? id,
    }));
    const textLengths = getDocumentTextLengths(ctx.db, "chapter", middle.map((chapter) => chapter.node_id));
    spans.push({
      from_index: entries[i - 1].index,
      to_index: entries[i].index,
      chapter_count: middle.length,
      written_chapters: middle.filter((chapter) => (textLengths.get(chapter.node_id) ?? 0) > 0).length,
      middle,
    });
  }

  return { marks: entries, spans };
}
