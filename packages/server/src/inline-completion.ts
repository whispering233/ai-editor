import {
  findOutlineNode,
  getDocument,
  listEntityNames,
  readOutlineFile,
} from "@whispering233/ai-editor-db";
import {
  buildEntityDictionary,
  DICTIONARY_ENTITY_TYPES,
  INLINE_SUGGESTION_MAX_ENTITIES,
  INLINE_SUGGESTION_PREV_TAIL_CHARS,
  isCompletionOverflow,
  orderVisibleChapters,
  truncate,
} from "@whispering233/ai-editor-shared";
import { tokenizeText } from "./analysis/tokenize.js";
import { HttpError } from "./middleware/error.js";
import type { ProjectContext } from "./project-context.js";

function entityLine(names: readonly string[]): string | undefined {
  if (names.length === 0) return undefined;
  return `## 本章已出现的人物与地点（只能按这些名字称呼，不得改名或另造）\n${names.join("、")}`;
}

function tailOf(text: string, chars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= chars) return trimmed;
  return trimmed.slice(trimmed.length - chars);
}

function structureLine(data: Record<string, unknown> | undefined): string | undefined {
  if (data === undefined) return undefined;
  const parts: string[] = [];
  const fn = data.function;
  const tension = data.tension;
  const tags = data.tags;
  if (typeof fn === "string" && fn.trim() !== "") parts.push(`结构功能：${fn}`);
  if (typeof tension === "string" && tension.trim() !== "") parts.push(`冲突强度：${tension}`);
  if (Array.isArray(tags) && tags.length > 0) {
    const tagText = tags.filter((tag): tag is string => typeof tag === "string" && tag.trim() !== "").join(" / ");
    if (tagText !== "") parts.push(`剧情线：${tagText}`);
  }
  return parts.length === 0 ? undefined : `## 本章结构\n${parts.join(" · ")}`;
}

function entitiesInText(project: ProjectContext, text: string): string[] {
  if (text.trim() === "") return [];
  const dictionary = buildEntityDictionary(
    listEntityNames(project.db, DICTIONARY_ENTITY_TYPES).map((row) => ({
      name: row.name,
      alias: row.alias ?? undefined,
    })),
  );
  if (dictionary.matcher === null) return [];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const token of tokenizeText(text, dictionary)) {
    if (token.kind !== "entity" || seen.has(token.word)) continue;
    seen.add(token.word);
    names.push(token.word);
    if (names.length >= INLINE_SUGGESTION_MAX_ENTITIES) break;
  }
  return names;
}

export interface CompletionInjectionInput {
  chapterId: string;
  beforeCursor: string;
}

export function buildCompletionInjection(project: ProjectContext, input: CompletionInjectionInput): string {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, input.chapterId);
  if (node === undefined || node.type !== "chapter" || node.deleted === true) {
    throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `章不存在: ${input.chapterId}`);
  }

  const data = node.data as Record<string, unknown> | undefined;
  const planSummary = typeof node.summary === "string" && node.summary.trim() !== "" ? node.summary.trim() : undefined;
  const resultSummary =
    data !== undefined && typeof data.result_summary === "string" && data.result_summary.trim() !== ""
      ? data.result_summary.trim()
      : undefined;

  const chapterLines = [`## 本章\n标题：${node.title}`];
  if (planSummary !== undefined) chapterLines.push(`计划摘要：${planSummary}`);
  if (resultSummary !== undefined) chapterLines.push(`实际进度：${resultSummary}`);

  const chapters = orderVisibleChapters(tree);
  const index = chapters.indexOf(input.chapterId);
  const previousId = index > 0 ? chapters[index - 1] : undefined;
  const previousText =
    previousId === undefined ? "" : (getDocument(project.db, "chapter", previousId)?.content_text ?? "");
  const previousTail = previousText.trim() === "" ? undefined : tailOf(previousText, INLINE_SUGGESTION_PREV_TAIL_CHARS);

  const sections = [
    chapterLines.join("\n"),
    structureLine(data),
    previousTail === undefined ? undefined : `## 上一章结尾（仅供衔接语气与场景，不要复述）\n${previousTail}`,
    entityLine(entitiesInText(project, input.beforeCursor)),
    `## 光标前正文（从这里往下接一段，不要复述）\n${truncate(input.beforeCursor, 1_000_000)}`,
  ];

  return sections.filter((section): section is string => section !== undefined).join("\n\n");
}

export class CompletionStopGuard {
  private text = "";
  private overflowed = false;

  onDelta(delta: string): boolean {
    if (this.overflowed) return true;
    this.text += delta;
    this.overflowed = isCompletionOverflow(this.text);
    return this.overflowed;
  }

  get overflow(): boolean {
    return this.overflowed;
  }

  get received(): string {
    return this.text;
  }
}
