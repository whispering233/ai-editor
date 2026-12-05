// 人物正文提及（第一版只支持人物；契约 = docs/api/30-api-entity.md「GET .../mentions」）
//
// 纯函数、按需扫描：调用方负责取可见章正文、未软删人物名录与章序；本模块不碰数据库。
// 匹配口径 = 全书人物词典的**最长优先整词**覆盖 + 目标词集合过滤 + ASCII 边界检查：
// - 词典包含全部未软删人物（name + alias），因此「顾明」不会在「顾明远」处命中（更长词优先）；
// - 若更长的名字没有对应实体，短名仍可能命中其子串——这是最长匹配词典的已知边界；
// - 单字词不入词典（`MIN_ENTITY_WORD_LENGTH`），两个词都短 → `indexable:false`。

import { MIN_ENTITY_WORD_LENGTH } from "@whispering233/ai-editor-shared";
import { buildEntityDictionary, type EntityNameEntry } from "./analysis/dictionary.js";

/** 扫描输入的一章（text = `document_records.content_text` 投影） */
export interface MentionChapterInput {
  chapterId: string;
  chapterLabel: string;
  chapterTitle: string;
  chapterNumber: number;
  text: string;
}

/** 目标人物的名字 / 假名（假名单值） */
export interface MentionTarget {
  name: string;
  alias?: string | null;
}

/** 一章的命中结果（响应 `items` 项） */
export interface CharacterMentionChapter {
  chapterId: string;
  chapterLabel: string;
  chapterTitle: string;
  chapterNumber: number;
  count: number;
  snippets: string[];
}

/** 首次出场（响应 `first`） */
export interface CharacterMentionFirst {
  chapterId: string;
  chapterLabel: string;
  chapterTitle: string;
  chapterNumber: number;
}

/** 扫描结果（分页由路由做；`items` 是全部命中章，按章序升序） */
export interface CharacterMentionScan {
  items: CharacterMentionChapter[];
  totalChapters: number;
  totalMentions: number;
  first: CharacterMentionFirst | null;
  indexable: boolean;
}

export interface CollectCharacterMentionsInput {
  target: MentionTarget;
  /** 全部未软删人物（name + alias；作为最长优先词典） */
  entities: readonly EntityNameEntry[];
  /** 可见章（按展示章序升序；调用方已过滤软删） */
  chapters: readonly MentionChapterInput[];
  snippetsPerChapter: number;
  snippetContextChars: number;
}

/** 目标词（name + alias，trim 后达到最小词长；去重） */
function targetWords(target: MentionTarget): string[] {
  const words = new Set<string>();
  for (const candidate of [target.name, target.alias]) {
    const word = candidate?.trim();
    if (word !== undefined && word.length >= MIN_ENTITY_WORD_LENGTH) words.add(word);
  }
  return [...words];
}

/** 纯 ASCII 字母 / 数字组成的词才做单词边界（中文名与含符号的名字按整词） */
function isAsciiAlnumWord(word: string): boolean {
  return /^[A-Za-z0-9]+$/.test(word);
}

function isAsciiAlnum(char: string): boolean {
  return /^[A-Za-z0-9]$/.test(char);
}


/**
 * 英文名首尾边界：`Ann` 不命中 `Anna` / `xAnn`。
 * 只在纯 ASCII 字母数字词上做；中文 / 含符号词直接放行（中文没有空格分词边界）。
 */
function hasAsciiWordBoundary(text: string, start: number, end: number, word: string): boolean {
  if (!isAsciiAlnumWord(word)) return true;
  const before = start > 0 ? text.charAt(start - 1) : "";
  const after = end < text.length ? text.charAt(end) : "";
  return !isAsciiAlnum(before) && !isAsciiAlnum(after);
}

/** 命中位置前后各 N 字符的纯文本摘录；截断处加省略号，空白压成单空格 */
function snippetOf(text: string, index: number, length: number, contextChars: number): string {
  const start = Math.max(0, index - contextChars);
  const end = Math.min(text.length, index + length + contextChars);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

/**
 * 扫描全部可见章，返回有命中的章（章序升序）、总次数、首次出场与可索引性。
 * 分页不在这里做：`totalChapters` / `totalMentions` / `first` 都要求扫完。
 */
export function collectCharacterMentions(input: CollectCharacterMentionsInput): CharacterMentionScan {
  const words = targetWords(input.target);
  if (words.length === 0) {
    return { items: [], totalChapters: 0, totalMentions: 0, first: null, indexable: false };
  }
  const wordSet = new Set(words);
  const dictionary = buildEntityDictionary(input.entities);
  const matcher = dictionary.matcher;
  if (matcher === null) {
    return { items: [], totalChapters: 0, totalMentions: 0, first: null, indexable: true };
  }

  const items: CharacterMentionChapter[] = [];
  let totalMentions = 0;

  for (const chapter of input.chapters) {
    if (chapter.text === "") continue;
    let count = 0;
    const snippets: string[] = [];
    for (const match of chapter.text.matchAll(matcher)) {
      const word = match[0];
      if (!wordSet.has(word)) continue;
      const index = match.index;
      const end = index + word.length;
      if (!hasAsciiWordBoundary(chapter.text, index, end, word)) continue;
      count += 1;
      if (snippets.length >= input.snippetsPerChapter) continue;
      const snippet = snippetOf(chapter.text, index, word.length, input.snippetContextChars);
      if (!snippets.includes(snippet)) snippets.push(snippet);
    }
    if (count === 0) continue;
    items.push({
      chapterId: chapter.chapterId,
      chapterLabel: chapter.chapterLabel,
      chapterTitle: chapter.chapterTitle,
      chapterNumber: chapter.chapterNumber,
      count,
      snippets,
    });
    totalMentions += count;
  }

  const firstChapter = items[0];
  const first =
    firstChapter === undefined
      ? null
      : {
          chapterId: firstChapter.chapterId,
          chapterLabel: firstChapter.chapterLabel,
          chapterTitle: firstChapter.chapterTitle,
          chapterNumber: firstChapter.chapterNumber,
        };

  return {
    items,
    totalChapters: items.length,
    totalMentions,
    first,
    indexable: true,
  };
}