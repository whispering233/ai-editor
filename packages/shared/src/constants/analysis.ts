export const ANALYSIS_DEFAULTS = {
  display: {
    words: 120,
    minFont: 11,
    maxFont: 34,
    maxBox: 480,
  },
  keywords: {
    minDocFreq: 3,
    minDocRatio: 0.05,
    minCount: 8,
  },
  entityExempt: true,
} as const;

export const ANALYSIS_LIMITS = {
  words: { min: 30, max: 300 },
  minFont: { min: 9, max: 14 },
  maxFont: { min: 28, max: 48, gap: 2 },
  maxBox: { options: [480, 640, 800] },
  minDocFreq: { min: 1, max: 200 },
  minDocRatio: { min: 0.01, max: 0.5 },
  minCount: { min: 1, max: 10000 },
  wordList: { maxItems: 200, maxChars: 20 },
} as const;

export interface AnalysisKeywordLimits {
  readonly minDocFreq: number;
  readonly minDocRatio: number;
  readonly minCount: number;
}
