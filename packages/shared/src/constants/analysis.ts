// 小说分析的**配置**缺省值与取值范围（**唯一一处定义**：客户端表单控件、客户端读侧夹逼、服务端 zod 校验全部从这里派生；口径见 docs/design/80-text-analysis.md §5.2）。散文与注释只引常量名、不复述数字；`display` 只影响客户端展示（不进端点 body），`keywords` / 词表 / `entityExempt` 经 `POST /analysis/text` 的 body 下发。

export const ANALYSIS_DEFAULTS = {
  display: {
    /** 词云候选条数（取响应 `words` 的前 N 条） */
    words: 120,
    /** 字号档两端（`sqrt(次数)` 归一映射的分母 / 分子端） */
    minFont: 11,
    maxFont: 34,
    /** 画布高度上限（CSS `clamp` 的上界；缺省档 = 档位表首项） */
    maxBox: 480,
  },
  keywords: {
    /** 主题词的最小覆盖章数（与比例门槛取大者，再用章数夹逼） */
    minDocFreq: 3,
    /** 主题词的最小覆盖率（**小数**：0.05 = 5%；表单按百分数显示） */
    minDocRatio: 0.05,
    /** 主题词的最小全书次数 */
    minCount: 8,
  },
  /** 专有词豁免：开 = 实体命中豁免清洗规则 + 专有词榜豁免门槛（词典命中与 `kind` 不受影响） */
  entityExempt: true,
} as const;

export const ANALYSIS_LIMITS = {
  /** 词云候选数区间 */
  words: { min: 30, max: 300 },
  /** 字号档区间 */
  minFont: { min: 9, max: 14 },
  /** `maxFont` 还必须比 `minFont` 至少大 `gap`（否则字号档退化成单档） */
  maxFont: { min: 28, max: 48, gap: 2 },
  /** 画布高度上限的**离散档位**（不是连续区间：越界值取最近档） */
  maxBox: { options: [480, 640, 800] },
  /** 关键词三门槛区间 */
  minDocFreq: { min: 1, max: 200 },
  minDocRatio: { min: 0.01, max: 0.5 },
  minCount: { min: 1, max: 10000 },
  /** 自定义词表（停用词 / 保留词各一份） */
  wordList: { maxItems: 200, maxChars: 20 },
} as const;

/** 关键词门槛形状（数值**放宽为 number**：`as const` 的字面量类型装不下配置值；内核与路由共用） */
export interface AnalysisKeywordLimits {
  readonly minDocFreq: number;
  readonly minDocRatio: number;
  readonly minCount: number;
}
