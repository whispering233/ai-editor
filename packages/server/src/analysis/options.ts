// 端点 body → 分析内核选项（snake_case 解析 + 缺省合并的唯一一处，口径见 docs/design/80-text-analysis.md §5.2–5.3）
//
// 为什么这一层在服务端：**缺省值只有 shared 一处定义**，但「body 缺省字段 → 缺省值」与「数组 → Set」
// 只发生一次——内核（tokenize / aggregate）拿到的永远是解析完的完整选项，不再各自判空。
import { ANALYSIS_DEFAULTS, type AnalysisKeywordLimits, type TextAnalysisReq } from "@whispering233/ai-editor-shared";

/** 分析内核的完整选项（已合并缺省，无可选字段） */
export interface AnalysisOptions {
  keywords: AnalysisKeywordLimits;
  /** 专有词豁免：清洗豁免 + 门槛豁免（词典命中与 `kind` 不受影响） */
  entityExempt: boolean;
  /** 自定义停用词（命中即丢） */
  stopwords: readonly string[];
  /** 自定义保留词（命中即留；与停用词同词冲突时保留词赢） */
  keepWords: readonly string[];
}

/** 解析请求体（三个门槛可缺省、两张词表可为空）→ 内核选项 */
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

/** 全缺省选项（空 body 路径与测试共用；与历史行为逐字段一致） */
export const DEFAULT_ANALYSIS_OPTIONS: AnalysisOptions = resolveAnalysisOptions({});
