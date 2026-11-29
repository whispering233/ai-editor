// 小说分析页（小说工作区 `#/analysis`；DESIGN.md `text-analysis-page` / docs/api/150-api-analysis.md）
//
// 契约要点：
// - 页头常驻模板（`section: h-full min-h-0 flex flex-col` + 内层 `flex min-h-0 flex-1 flex-col
//   overflow-y-auto`）；不新增色值 / 字号 / 圆角 / 阴影。
// - 二级 tab 是**页面 state**（不进 URL、不参与左栏高亮）；数据在页面壳**只拉一次**，切 tab 不重新请求。
// - 三视图共用一份响应：词频（按次数）/ 关键词（按覆盖率）/ 词云（前 N 个候选，见 word-cloud.tsx）。
// - 空书 = 一个 EmptyState（不渲染空表）；错误 = ErrorBanner + 页内重试（不整页白屏）。

import { useEffect, useMemo, useState } from "react";
import { Input, Segmented, Skeleton, Tabs } from "antd";
import type { TextAnalysisRes } from "@whispering233/ai-editor-shared";
import { ApiError, getTextAnalysis } from "../lib/api";
import {
  filterAnalysisWords,
  WORD_KIND_FILTER_OPTIONS,
  type WordKindFilter,
} from "../lib/analysis";
import { formatChars } from "../lib/writing-stats";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorBanner } from "@/components/ui/error-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionCard } from "@/components/ui/section-card";
import { WordCloud } from "@/components/analysis/word-cloud";
import { WordFrequencyTable } from "@/components/analysis/word-frequency-table";
import { TopicWords } from "@/components/analysis/topic-words";

/** 二级 tab（顺序 = 渲染顺序；默认「词云」= 首屏给整体印象，精确清单在「词频」） */
type AnalysisTab = "cloud" | "frequency" | "keywords";

function AnalysisSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Skeleton.Input active size="small" />
      </div>
      <SectionCard>
        <Skeleton active title={false} paragraph={{ rows: 8 }} />
      </SectionCard>
    </div>
  );
}

export default function TextAnalysis() {
  const [data, setData] = useState<TextAnalysisRes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [tab, setTab] = useState<AnalysisTab>("cloud");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<WordKindFilter>("all");

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    getTextAnalysis()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof ApiError ? cause.message : "加载失败，请重试");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const filteredWords = useMemo(
    () => filterAnalysisWords(data?.words ?? [], query, kind),
    [data, query, kind],
  );

  const summary = data?.summary ?? null;
  const description =
    summary === null
      ? "纯本地统计"
      : `全书 ${summary.chapters} 章 · ${formatChars(summary.chars)} 字 · 纯本地统计`;

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="小说分析"
        description={<span className="text-xs text-muted-foreground">{description}</span>}
        divider={false}
      />

      {error !== null && (
        <ErrorBanner
          className="mb-2"
          message={error}
          onRetry={() => setReloadTick((tick) => tick + 1)}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {data === null
          ? error === null && <AnalysisSkeleton />
          : data.summary.chapters === 0
            ? <EmptyState>还没有可分析的正文</EmptyState>
            : (
              <Tabs
                activeKey={tab}
                onChange={(key) => setTab(key as AnalysisTab)}
                items={[
                  {
                    key: "cloud",
                    label: "词云",
                    children: (
                      <WordCloud
                        words={data.words}
                        onSelectWord={(word) => {
                          setQuery(word);
                          setTab("frequency");
                        }}
                      />
                    ),
                  },
                  {
                    key: "frequency",
                    label: "词频",
                    children: (
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="w-48">
                            <Input
                              allowClear
                              placeholder="搜索词…"
                              value={query}
                              onChange={(event) => setQuery(event.target.value)}
                            />
                          </div>
                          <Segmented
                            value={kind}
                            onChange={(value) => setKind(value as WordKindFilter)}
                            options={WORD_KIND_FILTER_OPTIONS.map((option) => ({
                              value: option.value,
                              label: option.label,
                            }))}
                          />
                        </div>
                        {filteredWords.length === 0 ? (
                          <EmptyState padding="sm">没有匹配的词（仅在已收录的词内搜索）</EmptyState>
                        ) : (
                          <WordFrequencyTable
                            words={filteredWords}
                            totalChapters={data.summary.chapters}
                          />
                        )}
                      </div>
                    ),
                  },
                  {
                    key: "keywords",
                    label: "关键词",
                    children: (
                      <div className="flex flex-col gap-3">
                        <TopicWords
                          title="专有词"
                          words={data.keywords.entities}
                          totalChapters={data.summary.chapters}
                          emptyText="还没有专有词（人物 / 设定 / 地点的名字会出现在这里）"
                        />
                        <TopicWords
                          title="普通词"
                          words={data.keywords.plain}
                          totalChapters={data.summary.chapters}
                          emptyText="还没有够格上主题榜的普通词（需要跨多章反复出现）"
                        />
                      </div>
                    ),
                  },
                ]}
              />
            )}
      </div>
    </section>
  );
}
