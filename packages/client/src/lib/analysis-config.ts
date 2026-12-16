import { ANALYSIS_DEFAULTS, ANALYSIS_LIMITS, isRecord, type AnalysisKeywordLimits } from "@whispering233/ai-editor-shared";
import {
  browserStorage,
  parseLocalObject,
  storageRead,
  storageRemove,
  storageWrite,
  type RawStorage,
} from "./local-pref";

export interface AnalysisDisplayConfig {
  words: number;
  minFont: number;
  maxFont: number;
  maxBox: number;
}

export interface AnalysisBookConfig extends AnalysisKeywordLimits {
  entityExempt: boolean;
  stopwords: string[];
  keepWords: string[];
}

export type AnalysisStorage = RawStorage;

export const ANALYSIS_DISPLAY_STORAGE_KEY = "ai-editor:analysis-display";

const ANALYSIS_BOOK_STORAGE_PREFIX = "ai-editor:analysis:";

export function analysisBookStorageKey(projectId: string | null): string | null {
  return projectId === null ? null : `${ANALYSIS_BOOK_STORAGE_PREFIX}${projectId}`;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function nearestBoxOption(value: unknown): number {
  const options = ANALYSIS_LIMITS.maxBox.options;
  const fallback = ANALYSIS_DEFAULTS.display.maxBox;
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  let best: number = options[0];
  for (const option of options) {
    if (Math.abs(option - value) < Math.abs(best - value)) best = option;
  }
  return best;
}

export function normalizeWordList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const word = item.trim();
    if (word === "" || word.length > ANALYSIS_LIMITS.wordList.maxChars) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= ANALYSIS_LIMITS.wordList.maxItems) break;
  }
  return out;
}

export function defaultAnalysisDisplay(): AnalysisDisplayConfig {
  return { ...ANALYSIS_DEFAULTS.display };
}

export function defaultAnalysisBook(): AnalysisBookConfig {
  return {
    ...ANALYSIS_DEFAULTS.keywords,
    entityExempt: ANALYSIS_DEFAULTS.entityExempt,
    stopwords: [],
    keepWords: [],
  };
}

export function sanitizeDisplay(value: unknown): AnalysisDisplayConfig {
  const source = isRecord(value) ? value : {};
  const fallback = ANALYSIS_DEFAULTS.display;
  const minFont = clampInt(source.minFont, ANALYSIS_LIMITS.minFont.min, ANALYSIS_LIMITS.minFont.max, fallback.minFont);
  const maxFontFloor = Math.min(minFont + ANALYSIS_LIMITS.maxFont.gap, ANALYSIS_LIMITS.maxFont.max);
  const maxFont = clampInt(
    source.maxFont,
    Math.max(ANALYSIS_LIMITS.maxFont.min, maxFontFloor),
    ANALYSIS_LIMITS.maxFont.max,
    Math.max(fallback.maxFont, maxFontFloor),
  );
  return {
    words: clampInt(source.words, ANALYSIS_LIMITS.words.min, ANALYSIS_LIMITS.words.max, fallback.words),
    minFont,
    maxFont,
    maxBox: nearestBoxOption(source.maxBox ?? fallback.maxBox),
  };
}

export function sanitizeBook(value: unknown): AnalysisBookConfig {
  const source = isRecord(value) ? value : {};
  const fallback = ANALYSIS_DEFAULTS.keywords;
  const stopwords = normalizeWordList(source.stopwords);
  const keepWords = normalizeWordList(source.keepWords);
  const keepSet = new Set(keepWords);
  return {
    minDocFreq: clampInt(source.minDocFreq, ANALYSIS_LIMITS.minDocFreq.min, ANALYSIS_LIMITS.minDocFreq.max, fallback.minDocFreq),
    minDocRatio: clampNumber(source.minDocRatio, ANALYSIS_LIMITS.minDocRatio.min, ANALYSIS_LIMITS.minDocRatio.max, fallback.minDocRatio),
    minCount: clampInt(source.minCount, ANALYSIS_LIMITS.minCount.min, ANALYSIS_LIMITS.minCount.max, fallback.minCount),
    entityExempt:
      typeof source.entityExempt === "boolean" ? source.entityExempt : ANALYSIS_DEFAULTS.entityExempt,
    stopwords: stopwords.filter((word) => !keepSet.has(word)),
    keepWords,
  };
}

export function toAnalysisRequestBody(book: AnalysisBookConfig): {
  keywords: { min_doc_freq: number; min_doc_ratio: number; min_count: number };
  entity_exempt: boolean;
  stopwords: string[];
  keep_words: string[];
} {
  const clean = sanitizeBook(book);
  return {
    keywords: {
      min_doc_freq: clean.minDocFreq,
      min_doc_ratio: clean.minDocRatio,
      min_count: clean.minCount,
    },
    entity_exempt: clean.entityExempt,
    stopwords: clean.stopwords,
    keep_words: clean.keepWords,
  };
}

export function loadAnalysisDisplay(storage: AnalysisStorage | null = browserStorage()): AnalysisDisplayConfig {
  if (storage === null) return defaultAnalysisDisplay();
  return sanitizeDisplay(parseLocalObject(storageRead(storage, ANALYSIS_DISPLAY_STORAGE_KEY)));
}

export function saveAnalysisDisplay(
  config: AnalysisDisplayConfig,
  storage: AnalysisStorage | null = browserStorage(),
): void {
  if (storage === null) return;
  storageWrite(storage, ANALYSIS_DISPLAY_STORAGE_KEY, JSON.stringify(sanitizeDisplay(config)));
}

export function resetAnalysisDisplay(storage: AnalysisStorage | null = browserStorage()): void {
  storageRemove(storage, ANALYSIS_DISPLAY_STORAGE_KEY);
}

export function loadAnalysisBook(
  projectId: string | null,
  storage: AnalysisStorage | null = browserStorage(),
): AnalysisBookConfig {
  const key = analysisBookStorageKey(projectId);
  if (key === null || storage === null) return defaultAnalysisBook();
  return sanitizeBook(parseLocalObject(storageRead(storage, key)));
}

export function saveAnalysisBook(
  projectId: string | null,
  config: AnalysisBookConfig,
  storage: AnalysisStorage | null = browserStorage(),
): void {
  const key = analysisBookStorageKey(projectId);
  if (key === null || storage === null) return;
  storageWrite(storage, key, JSON.stringify(sanitizeBook(config)));
}

export function resetAnalysisBook(
  projectId: string | null,
  storage: AnalysisStorage | null = browserStorage(),
): void {
  const key = analysisBookStorageKey(projectId);
  if (key === null) return;
  storageRemove(storage, key);
}
