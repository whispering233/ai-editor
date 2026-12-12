import { ANALYSIS_DEFAULTS, type AnalysisKeywordLimits, type TextAnalysisReq } from "@whispering233/ai-editor-shared";

export interface AnalysisOptions {
  keywords: AnalysisKeywordLimits;
  entityExempt: boolean;
  stopwords: readonly string[];
  keepWords: readonly string[];
}

export function resolveAnalysisOptions(body: TextAnalysisReq): AnalysisOptions {
  const keywords = body.keywords ?? {};
  return {
    keywords: {
      minDocFreq: keywords.min_doc_freq ?? ANALYSIS_DEFAULTS.keywords.minDocFreq,
      minDocRatio: keywords.min_doc_ratio ?? ANALYSIS_DEFAULTS.keywords.minDocRatio,
      minCount: keywords.min_count ?? ANALYSIS_DEFAULTS.keywords.minCount,
    },
    entityExempt: body.entity_exempt ?? ANALYSIS_DEFAULTS.entityExempt,
    stopwords: body.stopwords ?? [],
    keepWords: body.keep_words ?? [],
  };
}

export const DEFAULT_ANALYSIS_OPTIONS: AnalysisOptions = resolveAnalysisOptions({});
