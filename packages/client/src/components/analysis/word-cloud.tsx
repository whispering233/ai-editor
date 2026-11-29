// 词云（DESIGN.md `text-analysis-page`「词云」）：`d3-cloud` 只出坐标，SVG 渲染 / 交互 / 配色 100% 自写
//（这是 DESIGN「图表不引第三方库」的唯一例外：它是布局算法，不是图表库）。
//
// 关键约束：
// - **布局必须在 effect 内跑**：SSR / node 单测没有 `document`，渲染期创建布局会抛；SSR 只出空壳。
// - **精灵图与渲染共用 `WORD_CLOUD_FONT_FAMILY`**：字体串不一致会压字（canvas 掩码与实际字形对不上）。
// - `overflow(false)` + 「已展示 K / 共 N 个候选词」的披露：框内放不下的词直接舍弃（长尾去词频表看）。
// - a11y：`<title>` + 同卡 `sr-only` 有序列表（读屏拿到等价文本）；**词本身不做 Tab 停靠点**
//   —— 候选数上限 = `ANALYSIS_LIMITS.words.max`，最坏上百次 Tab 会把键盘用户困住；
//   等价操作在「词频」tab（可搜索、全键盘可达）。
// - 候选数 / 字号档 / 画布高是**配置参数**（`options`）：改参数只触发重排，不发任何请求。

import { useEffect, useMemo, useRef, useState } from "react";
import CloudLayout, { type CloudSprite } from "d3-cloud";
import { SectionCard } from "@/components/ui/section-card";
import {
  selectCloudWords,
  wordCloudBoxHeight,
  wordCloudFontSize,
  WORD_CLOUD_FONT_FAMILY,
  WORD_CLOUD_MIN_BOX_PX,
  WORD_CLOUD_PADDING_PX,
  WORD_CLOUD_SEED,
  type AnalysisWord,
  type WordCloudOptions,
} from "@/lib/analysis";

/** 已放置的一个词（布局坐标以 0 为中心；`y` 是 alphabetic baseline） */
interface PlacedWord {
  text: string;
  x: number;
  y: number;
  size: number;
  count: number;
  kind: AnalysisWord["kind"];
}

/** 固定种子的伪随机（mulberry32）：布局可复现，不引入第三方 */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WordCloudProps {
  /** 词频清单（响应 `words`；本组件只取前 `options.words` 条） */
  words: readonly AnalysisWord[];
  /** 配置参数（候选数 / 字号档 / 画布高度上限）；改任一项只重排，不发请求 */
  options: WordCloudOptions;
  /** 点击某个词（页面据此切到词频 tab 并把搜索框填成该词） */
  onSelectWord: (word: string) => void;
}

export function WordCloud({ words, options, onSelectWord }: WordCloudProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** 布局实例与精灵图缓存跨 resize 复用：resize 只重跑 place()，不重新光栅化字形 */
  const layoutRef = useRef<CloudLayout | null>(null);
  const spriteCacheRef = useRef(new Map<string, CloudSprite<AnalysisWord, never>>());
  const [width, setWidth] = useState(0);
  const [placed, setPlaced] = useState<PlacedWord[]>([]);
  const candidates = useMemo(() => selectCloudWords(words, options.words), [words, options.words]);

  // 容器宽度（容器查询的 JS 侧：布局必须知道像素宽度，不能用 CSS 断点）
  useEffect(() => {
    const element = containerRef.current;
    if (element === null) return;
    const observer = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 布局（effect 内跑：SSR / node 环境没有 document）
  useEffect(() => {
    if (width <= 0 || candidates.length === 0) {
      setPlaced([]);
      return;
    }
    const height = wordCloudBoxHeight(width, options.maxBox);
    const counts = candidates.map((word) => word.count);
    const minCount = Math.min(...counts);
    const maxCount = Math.max(...counts);
    const layout = (layoutRef.current ??= new CloudLayout());
    // 每次重排都重置随机序列与边界：同一宽度多次进入得到同一布局（固定种子）
    layout.clear();
    layout
      .size([width, height])
      .overflow(false)
      .strategy("archimedean")
      .random(seededRandom(WORD_CLOUD_SEED));

    const cache = spriteCacheRef.current;
    if (cache.size > 2 * candidates.length * 8) cache.clear(); // 极端 resize 下防无限增长
    const sprites: Array<{ word: AnalysisWord; sprite: CloudSprite<AnalysisWord, never> }> = [];
    for (const word of candidates) {
      const size = wordCloudFontSize({
        count: word.count,
        minCount,
        maxCount,
        minFont: options.minFont,
        maxFont: options.maxFont,
      });
      const cacheKey = `${word.word}|${size}`;
      let sprite = cache.get(cacheKey);
      if (sprite === undefined) {
        const created = layout.getSprite(word.word, {
          size,
          font: WORD_CLOUD_FONT_FAMILY,
          padding: WORD_CLOUD_PADDING_PX,
          rotate: 0,
          datum: word,
        });
        if (created === null) continue; // 掩码失败（字体无法解析等）→ 跳过该词
        sprite = created;
        cache.set(cacheKey, sprite);
      }
      sprites.push({ word, sprite });
    }
    sprites.sort((a, b) => b.sprite.size - a.sprite.size);

    const next: PlacedWord[] = [];
    for (const { word, sprite } of sprites) {
      const spot = layout.place(sprite);
      if (spot === null) continue; // 放不下 = 舍弃（按字号从大到小放，丢的一定是长尾）
      // 次数 / 类型取**当前**词条（精灵图按 text+size 缓存，datum 可能是上一份数据的旧对象）
      next.push({
        text: word.word,
        x: spot.x,
        y: spot.y,
        size: spot.size,
        count: word.count,
        kind: word.kind,
      });
    }
    setPlaced(next);
  }, [width, candidates, options.minFont, options.maxFont, options.maxBox]);

  const height = width > 0 ? wordCloudBoxHeight(width, options.maxBox) : WORD_CLOUD_MIN_BOX_PX;

  return (
    <SectionCard title="词云">
      <div ref={containerRef} className="w-full">
        <svg
          role="group"
          aria-label="词云：全书高频词，点击词语跳到词频表"
          width={width > 0 ? width : "100%"}
          height={height}
        >
          <g transform={`translate(${width / 2}, ${height / 2})`}>
            {placed.map((word) => (
              <text
                key={word.text}
                x={word.x}
                y={word.y}
                fontSize={word.size}
                textAnchor="middle"
                className={
                  word.kind === "entity"
                    ? "cursor-pointer fill-current font-semibold text-primary"
                    : "cursor-pointer fill-current text-muted-foreground"
                }
                onClick={() => onSelectWord(word.text)}
              >
                <title>{`${word.text} · 出现 ${word.count} 次`}</title>
                {word.text}
              </text>
            ))}
          </g>
        </svg>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        已展示 {placed.length} / 共 {candidates.length} 个候选词 · 完整清单见「词频」
      </p>
      <ul className="sr-only">
        {candidates.map((word) => (
          <li key={word.word}>{`${word.word}：出现 ${word.count} 次`}</li>
        ))}
      </ul>
    </SectionCard>
  );
}
