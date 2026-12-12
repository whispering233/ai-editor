import {
  ANALYSIS_DEFAULTS,
  compareCodeUnit,
  type AnalysisKeywordLimits,
  type EntityDictionary,
} from "@whispering233/ai-editor-shared";
import { ANALYSIS_KEYWORD_LIMIT, ANALYSIS_TABLE_WORDS } from "./constants.js";
import { DEFAULT_ANALYSIS_OPTIONS, type AnalysisOptions } from "./options.js";
import { tokenizeText, type AnalysisWordKind } from "./tokenize.js";

export interface AnalysisWord {
  word: string;
  count: number;
  chapters: number;
  kind: AnalysisWordKind;
}

export interface AnalysisKeyword {
  word: string;
  count: number;
  chapters: number;
}

export interface TextAnalysisPayload {
  summary: {
    chapters: number;
    chars: number;
  };
  words: AnalysisWord[];
  keywords: {
    entities: AnalysisKeyword[];
    plain: AnalysisKeyword[];
  };
}

function compareByCount(a: AnalysisWord, b: AnalysisWord): number {
  return b.count - a.count || compareCodeUnit(a.word, b.word);
}

function compareByCoverage(a: AnalysisWord, b: AnalysisWord): number {
  return b.chapters - a.chapters || b.count - a.count || compareCodeUnit(a.word, b.word);
}

export function topicChapterGate(
  chapterCount: number,
  limits: AnalysisKeywordLimits = ANALYSIS_DEFAULTS.keywords,
): number {
  const ratioGate = Math.ceil(chapterCount * limits.minDocRatio);
  return Math.min(chapterCount, Math.max(limits.minDocFreq, ratioGate));
}

function toKeyword(word: AnalysisWord): AnalysisKeyword {
  return { word: word.word, count: word.count, chapters: word.chapters };
}

export function analyzeChapterTexts(
  texts: readonly string[],
  dictionary: EntityDictionary,
  options: AnalysisOptions = DEFAULT_ANALYSIS_OPTIONS,
): TextAnalysisPayload {
  const stats = new Map<string, { count: number; chapters: number; kind: AnalysisWordKind }>();
  const tokenOptions = {
    stopwords: new Set(options.stopwords),
    keepWords: new Set(options.keepWords),
    entityExempt: options.entityExempt,
  };
  let chars = 0;

  for (const text of texts) {
    chars += text.length;
    const seenInChapter = new Set<string>();
    for (const token of tokenizeText(text, dictionary, tokenOptions)) {
      const existing = stats.get(token.word);
      if (existing === undefined) {
        stats.set(token.word, { count: 1, chapters: 0, kind: token.kind });
      } else {
        existing.count += 1;
        if (token.kind === "entity") existing.kind = "entity";
      }
      seenInChapter.add(token.word);
    }
    for (const word of seenInChapter) {
      const entry = stats.get(word);
      if (entry !== undefined) entry.chapters += 1;
    }
  }

  const all: AnalysisWord[] = [...stats].map(([word, entry]) => ({
    word,
    count: entry.count,
    chapters: entry.chapters,
    kind: entry.kind,
  }));
  all.sort(compareByCount);

  const chapterCount = texts.length;
  const gate = topicChapterGate(chapterCount, options.keywords);
  const meetsGate = (word: AnalysisWord): boolean =>
    word.chapters >= gate && word.count >= options.keywords.minCount;
  const entityKeywords = all
    .filter((word) => word.kind === "entity" && (options.entityExempt || meetsGate(word)))
    .sort(compareByCoverage)
    .slice(0, ANALYSIS_KEYWORD_LIMIT)
    .map(toKeyword);
  const plainKeywords = all
    .filter((word) => word.kind === "plain" && meetsGate(word))
    .sort(compareByCoverage)
    .slice(0, ANALYSIS_KEYWORD_LIMIT)
    .map(toKeyword);

  return {
    summary: { chapters: chapterCount, chars },
    words: all.slice(0, ANALYSIS_TABLE_WORDS),
    keywords: { entities: entityKeywords, plain: plainKeywords },
  };
}
