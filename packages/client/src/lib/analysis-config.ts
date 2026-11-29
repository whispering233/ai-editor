// 小说分析的配置（口径 = docs/design/80-text-analysis.md §5.2–5.3；key 形状 = docs/design/config.md）
//
// 两组参数作用域不同，key 也就不同：
// - **显示参数**（候选数 / 字号档 / 画布高）全局一份：换书不该让字号又变回去；
// - **口径参数**（关键词三门槛 / 专有词豁免 / 停用词 / 保留词）按书一份：门槛与书的篇幅、专名强相关。
//
// 读侧宽容三条纪律（不得改成报错）：
// ① 坏 JSON / 类型不对 / 缺字段 → **逐字段**回落缺省（不整份丢弃、不抛错、不弹提示）；
// ② 连续值越界 → 夹逼到 `ANALYSIS_LIMITS`；**离散档（画布高）取最近档**（手改成 700 → 640）；
// ③ 两表冲突（同词同时在停用与保留）→ **保留词赢**，直接从停用表剔掉，别让用户自己解矛盾。
import { ANALYSIS_DEFAULTS, ANALYSIS_LIMITS, type AnalysisKeywordLimits } from "@whispering233/ai-editor-shared";

/** 词云侧显示参数（全局一份） */
export interface AnalysisDisplayConfig {
  /** 词云候选条数 */
  words: number;
  /** 字号档两端 */
  minFont: number;
  maxFont: number;
  /** 画布高度上限（离散档） */
  maxBox: number;
}

/** 统计口径参数（按书一份） */
export interface AnalysisBookConfig extends AnalysisKeywordLimits {
  /** 专有词豁免：清洗豁免 + 门槛豁免（词典命中与 kind 不变） */
  entityExempt: boolean;
  /** 自定义停用词（命中即丢） */
  stopwords: string[];
  /** 自定义保留词（命中即留；与停用词同词冲突时保留词赢） */
  keepWords: string[];
}

/** 本机存储的读写面（注入用；浏览器传 `window.localStorage`） */
export interface AnalysisStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 显示参数的 localStorage key（全局，不按书） */
export const ANALYSIS_DISPLAY_STORAGE_KEY = "ai-editor:analysis-display";

/** 口径参数的 localStorage key 前缀（按书隔离：`ai-editor:analysis:{projectId}`） */
const ANALYSIS_BOOK_STORAGE_PREFIX = "ai-editor:analysis:";

/** 按书 key；无打开项目 = `null`（没有可归属的书 ⇒ 不落盘，读回落缺省） */
export function analysisBookStorageKey(projectId: string | null): string | null {
  return projectId === null ? null : `${ANALYSIS_BOOK_STORAGE_PREFIX}${projectId}`;
}

/** 浏览器 localStorage（SSR / 隐私模式 → null；访问本身也可能抛） */
function browserStorage(): AnalysisStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 整数夹逼：非有限数 / 类型错 → 缺省；越界 → 夹到区间 */
function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** 小数夹逼（覆盖率一类的比例值） */
function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** 离散档取最近档（并列取较小档） */
function nearestBoxOption(value: unknown): number {
  const options = ANALYSIS_LIMITS.maxBox.options;
  const fallback = ANALYSIS_DEFAULTS.display.maxBox;
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  // 显式 `number`：`options` 是 readonly 字面量元组，否则 `best` 会被推成 `480` 这类字面量类型
  let best: number = options[0];
  for (const option of options) {
    if (Math.abs(option - value) < Math.abs(best - value)) best = option;
  }
  return best;
}

/** 自定义词表归一：trim → 去空 → 去重（保序）→ 丢超长 → 截断条数 */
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

/** 缺省显示参数（工厂：每次给新对象，调用方随便改） */
export function defaultAnalysisDisplay(): AnalysisDisplayConfig {
  return { ...ANALYSIS_DEFAULTS.display };
}

/** 缺省口径参数 */
export function defaultAnalysisBook(): AnalysisBookConfig {
  return {
    ...ANALYSIS_DEFAULTS.keywords,
    entityExempt: ANALYSIS_DEFAULTS.entityExempt,
    stopwords: [],
    keepWords: [],
  };
}

/** 显示参数归一（越界夹逼、离散取最近档、`maxFont ≥ minFont + gap`） */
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

/** 口径参数归一（三门槛夹逼、词表归一、保留词赢过停用词） */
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

/**
 * 口径参数 → 端点请求体（**camelCase → snake_case 的唯一转换点**）。
 * 四个字段全量下发（不做"只发非缺省项"的差分）：请求自描述，服务端缺省值将来变了也不会让
 * 本机已保存的配置悄悄失效；代价只是几十字节。
 */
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

/** 解析本机存的一段 JSON：空 / 坏 JSON / 非对象 → `null`（调用方回落缺省） */
function parseStoredObject(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch (error) {
    void error;
    return null;
  }
}

/** 读显示参数（坏值逐字段回落缺省；读取本身抛也不影响进页） */
export function loadAnalysisDisplay(storage: AnalysisStorage | null = browserStorage()): AnalysisDisplayConfig {
  if (storage === null) return defaultAnalysisDisplay();
  try {
    return sanitizeDisplay(parseStoredObject(storage.getItem(ANALYSIS_DISPLAY_STORAGE_KEY)));
  } catch (error) {
    void error;
    return defaultAnalysisDisplay();
  }
}

/** 写显示参数（配额 / 隐私模式失败静默——偏好丢失不影响功能） */
export function saveAnalysisDisplay(
  config: AnalysisDisplayConfig,
  storage: AnalysisStorage | null = browserStorage(),
): void {
  if (storage === null) return;
  try {
    storage.setItem(ANALYSIS_DISPLAY_STORAGE_KEY, JSON.stringify(sanitizeDisplay(config)));
  } catch (error) {
    void error; // 配额 / 隐私模式：偏好丢失不影响功能
  }
}

/** 恢复显示参数缺省（删 key，读侧回落——不写一份复制的缺省值） */
export function resetAnalysisDisplay(storage: AnalysisStorage | null = browserStorage()): void {
  if (storage === null) return;
  try {
    storage.removeItem(ANALYSIS_DISPLAY_STORAGE_KEY);
  } catch (error) {
    void error; // 删不掉等同于保留旧值，不影响功能
  }
}

/** 读口径参数（按书；无项目 / 坏值 → 缺省） */
export function loadAnalysisBook(
  projectId: string | null,
  storage: AnalysisStorage | null = browserStorage(),
): AnalysisBookConfig {
  const key = analysisBookStorageKey(projectId);
  if (key === null || storage === null) return defaultAnalysisBook();
  try {
    return sanitizeBook(parseStoredObject(storage.getItem(key)));
  } catch (error) {
    void error;
    return defaultAnalysisBook();
  }
}

/** 写口径参数（按书；无项目不落盘） */
export function saveAnalysisBook(
  projectId: string | null,
  config: AnalysisBookConfig,
  storage: AnalysisStorage | null = browserStorage(),
): void {
  const key = analysisBookStorageKey(projectId);
  if (key === null || storage === null) return;
  try {
    storage.setItem(key, JSON.stringify(sanitizeBook(config)));
  } catch (error) {
    void error; // 配额 / 隐私模式：偏好丢失不影响功能
  }
}

/** 恢复口径参数缺省（删 key） */
export function resetAnalysisBook(
  projectId: string | null,
  storage: AnalysisStorage | null = browserStorage(),
): void {
  const key = analysisBookStorageKey(projectId);
  if (key === null || storage === null) return;
  try {
    storage.removeItem(key);
  } catch (error) {
    void error; // 删不掉等同于保留旧值，不影响功能
  }
}
