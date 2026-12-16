import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Input, Segmented, Skeleton, Tabs } from "antd";
import type { TextAnalysisReq, TextAnalysisRes } from "@whispering233/ai-editor-shared";
import { ApiError, getTextAnalysis } from "../lib/api";
import {
  filterAnalysisWords,
  WORD_KIND_FILTER_OPTIONS,
  type WordKindFilter,
} from "../lib/analysis";
import { toAnalysisRequestBody } from "../lib/analysis-config";
import { ANALYSIS_RECOMPUTE_DEBOUNCE_MS } from "../lib/ui-timing";
import { formatChars } from "../lib/writing-stats";
import { useAnalysisConfig } from "../hooks/use-analysis-config";
import { useCancellableEffect } from "../hooks/use-cancellable-effect";
import { useProjectStore } from "../stores/project";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorBanner } from "@/components/ui/error-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionCard } from "@/components/ui/section-card";
import { AnalysisConfigPanel } from "@/components/analysis/analysis-config-panel";
import { WordCloud } from "@/components/analysis/word-cloud";
import { WordFrequencyTable } from "@/components/analysis/word-frequency-table";
import { TopicWords } from "@/components/analysis/topic-words";

type AnalysisTab = "cloud" | "frequency" | "keywords" | "config";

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
  const projectId = useProjectStore((s) => s.config?.id ?? null);
  const { display, book, setDisplay, setBook, resetDisplay, resetBook, resetAll } =
    useAnalysisConfig(projectId);

  const [data, setData] = useState<TextAnalysisRes | null>(null);
  const hasDataRef = useRef(false);
  const [recomputing, setRecomputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [tab, setTab] = useState<AnalysisTab>("cloud");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<WordKindFilter>("all");

  const requestBody = useMemo<TextAnalysisReq>(() => toAnalysisRequestBody(book), [book]);
  const requestKey = JSON.stringify(requestBody);
  const [appliedBody, setAppliedBody] = useState<TextAnalysisReq>(requestBody);
  const appliedKey = JSON.stringify(appliedBody);

  useEffect(() => {
    if (requestKey === appliedKey) return;
    const timer = setTimeout(() => setAppliedBody(requestBody), ANALYSIS_RECOMPUTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [requestKey, appliedKey, requestBody]);

  const previousProjectRef = useRef(projectId);
  useEffect(() => {
    const previous = previousProjectRef.current;
    previousProjectRef.current = projectId;
    if (previous === null || previous === projectId) return;
    setAppliedBody(toAnalysisRequestBody(book));
  }, [projectId, book]);

  useCancellableEffect((isCancelled) => {
    setError(null);
    if (hasDataRef.current) setRecomputing(true);
    getTextAnalysis(appliedBody)
      .then((res) => {
        hasDataRef.current = true;
        if (!isCancelled()) setData(res);
      })
      .catch((cause) => {
        if (!isCancelled()) setError(cause instanceof ApiError ? cause.message : "加载失败，请重试");
      })
      .finally(() => {
        if (!isCancelled()) setRecomputing(false);
      });
  }, [appliedBody, reloadTick, projectId]);

  const filteredWords = useMemo(
    () => filterAnalysisWords(data?.words ?? [], query, kind),
    [data, query, kind],
  );

  const summary = data?.summary ?? null;
  const description =
    summary === null
      ? "纯本地统计"
      : `全书 ${summary.chapters} 章 · ${formatChars(summary.chars)} 字 · 纯本地统计`;

  const renderDataTab = (render: (payload: TextAnalysisRes) => ReactNode): ReactNode => {
    if (data === null) return error === null ? <AnalysisSkeleton /> : null;
    if (data.summary.chapters === 0) return <EmptyState>还没有可分析的正文</EmptyState>;
    return render(data);
  };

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
        <Tabs
          activeKey={tab}
          onChange={(key) => setTab(key as AnalysisTab)}
          items={[
            {
              key: "cloud",
              label: "词云",
              children: renderDataTab((payload) => (
                <WordCloud
                  words={payload.words}
                  options={display}
                  onSelectWord={(word) => {
                    setQuery(word);
                    setTab("frequency");
                  }}
                />
              )),
            },
            {
              key: "frequency",
              label: "词频",
              children: renderDataTab((payload) => (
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
                      totalChapters={payload.summary.chapters}
                    />
                  )}
                </div>
              )),
            },
            {
              key: "keywords",
              label: "关键词",
              children: renderDataTab((payload) => (
                <div className="flex flex-col gap-3">
                  <TopicWords
                    title="专有词"
                    words={payload.keywords.entities}
                    totalChapters={payload.summary.chapters}
                    emptyText="还没有专有词（人物 / 设定 / 地点的名字会出现在这里）"
                  />
                  <TopicWords
                    title="普通词"
                    words={payload.keywords.plain}
                    totalChapters={payload.summary.chapters}
                    emptyText="还没有够格上主题榜的普通词（需要跨多章反复出现）"
                  />
                </div>
              )),
            },
            {
              key: "config",
              label: "配置",
              children: (
                <AnalysisConfigPanel
                  display={display}
                  book={book}
                  onDisplayChange={setDisplay}
                  onBookChange={setBook}
                  onResetDisplay={resetDisplay}
                  onResetBook={resetBook}
                  onResetAll={resetAll}
                  recomputing={recomputing}
                />
              ),
            },
          ]}
        />
      </div>
    </section>
  );
}
