import {
  getPracticePiece,
  getPracticeSample,
  getStylePack,
  readProjectFile,
  updatePracticeFeedback,
  updatePracticePieceFeedback,
  updatePracticePieceTopic,
  type PracticePieceRow,
  type PracticeSampleRow,
} from "@whispering233/ai-editor-db";
import {
  MAX_FEEDBACK_DIMENSIONS,
  PRACTICE_OTHER_WORK_LABEL,
  resolveAuthor,
  resolveWork,
  type AuthorEntry,
  type PracticeFeedbackCard,
} from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { DEFAULT_TEXT_PAGE_CHARS, MAX_TEXT_PAGE_CHARS } from "./manuscript.js";
import type {
  FeedbackDimensionArgs,
  FreeDraftPageArgs,
  PracticeTextPageArgs,
  StyleNotesPageArgs,
  SubmitFreeFeedbackArgs,
  SubmitPracticeTopicArgs,
  SubmitStyleFeedbackArgs,
} from "../schemas/index.js";

export interface PracticeTextPage {
  char_count: number;
  offset: number;
  returned_chars: number;
  text: string;
  truncated: boolean;
}

export interface PracticeSampleTextPage extends PracticeTextPage {
  sample_id: string;
  work_name: string;
  excerpt_label: string;
}

export interface FreeDraftTextPage extends PracticeTextPage {
  piece_id: string;
}

export interface StyleNotesTextPage extends PracticeTextPage {
  author_id: string;
  author_name: string;
  customized: boolean;
}

export interface SubmitFeedbackResult {
  saved: true;
  dimension_count: number;
  dropped_quotes: number;
}

export interface SubmitPracticeTopicResult {
  saved: true;
  piece_id: string;
}

function currentAuthor(ctx: ToolContext): AuthorEntry | null {
  return resolveAuthor(readProjectFile(ctx.outlineDir)?.author_id);
}

function requireAuthor(ctx: ToolContext): AuthorEntry {
  const author = currentAuthor(ctx);
  if (author === null) {
    throw new Error("练习工作区未关联预置作家（project.json 的 author_id 缺失或未知）");
  }
  return author;
}

function effectiveStyleNotes(ctx: ToolContext, author: AuthorEntry): { content: string; customized: boolean } {
  const override = getStylePack(ctx.db, author.id);
  return { content: override?.content ?? author.styleNotes, customized: override !== null };
}

function workNameOf(author: AuthorEntry | null, workId: string | null): string {
  if (author === null || workId === null) return PRACTICE_OTHER_WORK_LABEL;
  return resolveWork(author.id, workId)?.name ?? PRACTICE_OTHER_WORK_LABEL;
}

function requireSample(ctx: ToolContext, sampleId: string): PracticeSampleRow {
  const sample = getPracticeSample(ctx.db, sampleId);
  if (sample === null) throw new Error(`练习样本不存在（sample_id=${sampleId}）`);
  return sample;
}

function requirePiece(ctx: ToolContext, pieceId: string): PracticePieceRow {
  const piece = getPracticePiece(ctx.db, pieceId);
  if (piece === null) throw new Error(`自由练习不存在（piece_id=${pieceId}）`);
  return piece;
}

function readTextPage<T extends object>(
  fields: T,
  sourceText: string,
  args: { offset?: number; max_chars?: number },
): T & PracticeTextPage {
  const offset = args.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error(`offset 必须为非负整数: ${String(args.offset)}`);
  }
  const maxChars = Math.min(
    MAX_TEXT_PAGE_CHARS,
    Math.max(1, Math.trunc(args.max_chars ?? DEFAULT_TEXT_PAGE_CHARS)),
  );

  const slice = sourceText.slice(offset, offset + maxChars);
  const truncated = offset + slice.length < sourceText.length;
  const text = truncated
    ? `${slice}\n\n（已截断，可用 offset=${offset + slice.length} 继续读取）`
    : slice;

  return { ...fields, char_count: sourceText.length, offset, returned_chars: slice.length, text, truncated };
}

function readPracticeSamplePage(
  ctx: ToolContext,
  args: PracticeTextPageArgs,
  pick: (sample: PracticeSampleRow) => string,
): PracticeSampleTextPage {
  const sample = requireSample(ctx, args.sample_id);
  return readTextPage(
    {
      sample_id: sample.id,
      work_name: workNameOf(currentAuthor(ctx), sample.work_id),
      excerpt_label: sample.excerpt_label,
    },
    pick(sample),
    args,
  );
}

export function runGetPracticeSample(ctx: ToolContext, args: PracticeTextPageArgs): PracticeSampleTextPage {
  return readPracticeSamplePage(ctx, args, (sample) => sample.text);
}

export function runGetPracticeDraft(ctx: ToolContext, args: PracticeTextPageArgs): PracticeSampleTextPage {
  return readPracticeSamplePage(ctx, args, (sample) => sample.draft);
}

export function runGetFreeDraft(ctx: ToolContext, args: FreeDraftPageArgs): FreeDraftTextPage {
  const piece = requirePiece(ctx, args.piece_id);
  return readTextPage({ piece_id: piece.id }, piece.draft, args);
}

export function runGetStyleNotes(ctx: ToolContext, args: StyleNotesPageArgs): StyleNotesTextPage {
  const author = requireAuthor(ctx);
  const notes = effectiveStyleNotes(ctx, author);
  return readTextPage(
    { author_id: author.id, author_name: author.name, customized: notes.customized },
    notes.content,
    args,
  );
}

function keepVerbatimQuotes(quotes: readonly string[], source: string, dropped: { count: number }): string[] {
  const kept: string[] = [];
  for (const quote of quotes) {
    if (quote.trim() !== "" && source.includes(quote)) kept.push(quote);
    else dropped.count++;
  }
  return kept;
}

function assertDimensionLimit(count: number): void {
  if (count > MAX_FEEDBACK_DIMENSIONS) {
    throw new Error(
      `dimensions 最多 ${MAX_FEEDBACK_DIMENSIONS} 个维度（收到 ${count} 个）——请合并或删减维度后重试`,
    );
  }
}

function toDimensions(
  dimensions: readonly FeedbackDimensionArgs[],
  evidence: string,
  draft: string,
  dropped: { count: number },
): PracticeFeedbackCard["dimensions"] {
  return dimensions.map((dimension) => ({
    name: dimension.name,
    sample_trait: dimension.sample_trait,
    draft_trait: dimension.draft_trait,
    sample_quotes: keepVerbatimQuotes(dimension.sample_quotes ?? [], evidence, dropped),
    draft_quotes: keepVerbatimQuotes(dimension.draft_quotes ?? [], draft, dropped),
    advice: dimension.advice,
  }));
}

function saveFeedback(
  args: { dimensions: readonly FeedbackDimensionArgs[]; summary?: string },
  source: string,
  draft: string,
  save: (card: PracticeFeedbackCard) => boolean,
  missingMessage: string,
): SubmitFeedbackResult {
  assertDimensionLimit(args.dimensions.length);
  const dropped = { count: 0 };
  const dimensions = toDimensions(args.dimensions, source, draft, dropped);
  const card: PracticeFeedbackCard =
    args.summary === undefined ? { dimensions } : { dimensions, summary: args.summary };
  if (!save(card)) throw new Error(missingMessage);
  return { saved: true, dimension_count: dimensions.length, dropped_quotes: dropped.count };
}

export function runSubmitStyleFeedback(ctx: ToolContext, args: SubmitStyleFeedbackArgs): SubmitFeedbackResult {
  const sample = requireSample(ctx, args.sample_id);
  const save = (card: PracticeFeedbackCard) => updatePracticeFeedback(ctx.db, sample.id, card) !== null;
  return saveFeedback(args, sample.text, sample.draft, save, `练习样本不存在（sample_id=${args.sample_id}）`);
}

export function runSubmitFreeFeedback(ctx: ToolContext, args: SubmitFreeFeedbackArgs): SubmitFeedbackResult {
  const piece = requirePiece(ctx, args.piece_id);
  const notes = effectiveStyleNotes(ctx, requireAuthor(ctx)).content;
  const save = (card: PracticeFeedbackCard) => updatePracticePieceFeedback(ctx.db, piece.id, card) !== null;
  return saveFeedback(args, notes, piece.draft, save, `自由练习不存在（piece_id=${args.piece_id}）`);
}

export function runSubmitPracticeTopic(
  ctx: ToolContext,
  args: SubmitPracticeTopicArgs,
): SubmitPracticeTopicResult {
  const piece = requirePiece(ctx, args.piece_id);
  if (piece.topic.trim() !== "") {
    throw new Error(`该篇已有题目（piece_id=${piece.id}）——出题不覆盖已出的题；请新建一篇后重试`);
  }
  const topic = args.topic.trim();
  if (topic === "") throw new Error("题目不能为空");

  const patch = args.brief === undefined ? { topic } : { topic, brief: args.brief };
  if (updatePracticePieceTopic(ctx.db, piece.id, patch) === null) {
    throw new Error(`自由练习不存在（piece_id=${args.piece_id}）`);
  }
  return { saved: true, piece_id: piece.id };
}
