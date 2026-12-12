import {
  buildEntityDictionary,
  findEntityMatches,
  MIN_ENTITY_WORD_LENGTH,
  type EntityNameEntry,
} from "@whispering233/ai-editor-shared";

export interface MentionChapterInput {
  chapterId: string;
  chapterLabel: string;
  chapterTitle: string;
  chapterNumber: number;
  text: string;
}

export interface MentionTarget {
  name: string;
  alias?: string | null;
}

export interface CharacterMentionChapter {
  chapterId: string;
  chapterLabel: string;
  chapterTitle: string;
  chapterNumber: number;
  count: number;
  snippets: string[];
}

export interface CharacterMentionFirst {
  chapterId: string;
  chapterLabel: string;
  chapterTitle: string;
  chapterNumber: number;
}

export interface CharacterMentionScan {
  items: CharacterMentionChapter[];
  totalChapters: number;
  totalMentions: number;
  first: CharacterMentionFirst | null;
  indexable: boolean;
}

export interface CollectCharacterMentionsInput {
  target: MentionTarget;
  entities: readonly EntityNameEntry[];
  chapters: readonly MentionChapterInput[];
  snippetsPerChapter: number;
  snippetContextChars: number;
}

function targetWords(target: MentionTarget): string[] {
  const words = new Set<string>();
  for (const candidate of [target.name, target.alias]) {
    const word = candidate?.trim();
    if (word !== undefined && word.length >= MIN_ENTITY_WORD_LENGTH) words.add(word);
  }
  return [...words];
}

function snippetOf(text: string, index: number, length: number, contextChars: number): string {
  const start = Math.max(0, index - contextChars);
  const end = Math.min(text.length, index + length + contextChars);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

export function collectCharacterMentions(input: CollectCharacterMentionsInput): CharacterMentionScan {
  const words = targetWords(input.target);
  if (words.length === 0) {
    return { items: [], totalChapters: 0, totalMentions: 0, first: null, indexable: false };
  }
  const wordSet = new Set(words);
  const dictionary = buildEntityDictionary(input.entities);
  if (dictionary.matcher === null) {
    return { items: [], totalChapters: 0, totalMentions: 0, first: null, indexable: true };
  }

  const items: CharacterMentionChapter[] = [];
  let totalMentions = 0;

  for (const chapter of input.chapters) {
    if (chapter.text === "") continue;
    let count = 0;
    const snippets: string[] = [];
    for (const match of findEntityMatches(chapter.text, dictionary)) {
      const { word, from: index } = match;
      if (!wordSet.has(word)) continue;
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