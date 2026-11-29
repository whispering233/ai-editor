// 聚合与排序（口径见 docs/design/80-text-analysis.md §4）
//
// 一次遍历产出：全书次数 / 章级文档频次 / 词条类型；词频清单按次数降序，主题词按覆盖率降序。
// **主题词不得改用章级 IDF**：以章为文档时 df 高 = 主题词、df 低 = 章节局部词，语义正好相反
//（主角 df = 章数，在 ln(N/df) 口径下权重归零）。章级特征词属后续版本。
//
// 纯函数模块：入参是「已与未软删章取交的正文列表」与词典，不碰数据库、不碰 HTTP。

import {
  ANALYSIS_KEYWORD_LIMIT,
  ANALYSIS_TABLE_WORDS,
  ANALYSIS_TOPIC_MIN_COUNT,
  ANALYSIS_TOPIC_MIN_DOC_FREQ,
  ANALYSIS_TOPIC_MIN_DOC_RATIO,
} from "./constants.js";
import type { EntityDictionary } from "./dictionary.js";
import { compareCodeUnit } from "./order.js";
import { tokenizeText, type AnalysisWordKind } from "./tokenize.js";

/** 词频条目（响应 `words` 的元素） */
export interface AnalysisWord {
  word: string;
  count: number;
  chapters: number;
  kind: AnalysisWordKind;
}

/** 主题词条目（响应 `keywords.*` 的元素；只给两个可解释量，不暴露分值） */
export interface AnalysisKeyword {
  word: string;
  count: number;
  chapters: number;
}

/** 一次全书分析的完整结果（= `GET /api/v1/analysis/text` 的响应体，路由不再二次加工） */
export interface TextAnalysisPayload {
  summary: {
    /** 参与统计的章数（有正文的未软删章） */
    chapters: number;
    /** 这些章 `content_text` 的字符数之和（JS 字符串长度口径） */
    chars: number;
  };
  /** 词频清单：次数降序、同分码元序、上限 `ANALYSIS_TABLE_WORDS` */
  words: AnalysisWord[];
  /** 主题词：专有词 / 普通词两组，各上限 `ANALYSIS_KEYWORD_LIMIT` */
  keywords: {
    entities: AnalysisKeyword[];
    plain: AnalysisKeyword[];
  };
}

/** 词频排序：次数降序 → 同分码元序（平台无关） */
function compareByCount(a: AnalysisWord, b: AnalysisWord): number {
  return b.count - a.count || compareCodeUnit(a.word, b.word);
}

/**
 * 主题词排序：覆盖率降序（= `chapters` 降序，章数对全体相同）→ 次数降序 → 码元序。
 * 不显示分值：两个原始量本身就能被用户验证。
 */
function compareByCoverage(a: AnalysisWord, b: AnalysisWord): number {
  return b.chapters - a.chapters || b.count - a.count || compareCodeUnit(a.word, b.word);
}

/** 主题词门槛：`min(章数, max(最小章数, 比例 × 章数))`——短书不会被整张清空（导出供单测） */
export function topicChapterGate(chapterCount: number): number {
  const ratioGate = Math.ceil(chapterCount * ANALYSIS_TOPIC_MIN_DOC_RATIO);
  return Math.min(chapterCount, Math.max(ANALYSIS_TOPIC_MIN_DOC_FREQ, ratioGate));
}

function toKeyword(word: AnalysisWord): AnalysisKeyword {
  return { word: word.word, count: word.count, chapters: word.chapters };
}

/**
 * 分析若干章的正文（调用方负责：只传未软删章、且章序无关）。
 * `chars` = 全部正文长度之和；空输入返回 0 与两个空数组（端点仍是 200）。
 */
export function analyzeChapterTexts(
  texts: readonly string[],
  dictionary: EntityDictionary,
): TextAnalysisPayload {
  const stats = new Map<string, { count: number; chapters: number; kind: AnalysisWordKind }>();
  let chars = 0;

  for (const text of texts) {
    chars += text.length;
    const seenInChapter = new Set<string>();
    for (const token of tokenizeText(text, dictionary)) {
      const existing = stats.get(token.word);
      if (existing === undefined) {
        stats.set(token.word, { count: 1, chapters: 0, kind: token.kind });
      } else {
        existing.count += 1;
        // 同一串字既命中词典又走了分词时，按「专有词」计（词典覆盖优先，与 L2 一致）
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
  const gate = topicChapterGate(chapterCount);
  const entityKeywords = all
    .filter((word) => word.kind === "entity") // 专名天然低频：实体词豁免门槛
    .sort(compareByCoverage)
    .slice(0, ANALYSIS_KEYWORD_LIMIT)
    .map(toKeyword);
  const plainKeywords = all
    .filter((word) => word.kind === "plain" && word.chapters >= gate && word.count >= ANALYSIS_TOPIC_MIN_COUNT)
    .sort(compareByCoverage)
    .slice(0, ANALYSIS_KEYWORD_LIMIT)
    .map(toKeyword);

  return {
    summary: { chapters: chapterCount, chars },
    words: all.slice(0, ANALYSIS_TABLE_WORDS),
    keywords: { entities: entityKeywords, plain: plainKeywords },
  };
}
