// 小说分析页（小说工作区 `#/analysis`；DESIGN.md `text-analysis-page` / docs/api/150-api-analysis.md）
//
// 契约要点：
// - 页头常驻模板（`section: h-full min-h-0 flex flex-col` + 内层 `flex min-h-0 flex-1 flex-col
//   overflow-y-auto`）；不新增色值 / 字号 / 圆角 / 阴影。
// - 二级 tab 是**页面 state**（不进 URL、不参与左栏高亮）：词云 / 词频 / 关键词 / **配置**（恒末位）。
// - **Tabs 恒渲染**：加载骨架与空态只落在三个数据 tab 内——空书也要能进配置 tab 调参数。
// - 数据在页面壳按需拉：进页一次；口径参数变更后防抖重算一次（`ANALYSIS_RECOMPUTE_DEBOUNCE_MS`），
//   **重算不清空旧数据**（否则每次调参都闪一次骨架）；显示参数（词云候选数 / 字号 / 画布高）只重排、不发请求。
// - 三视图共用一份响应：词频（按次数）/ 关键词（按覆盖率）/ 词云（前 N 个候选，见 word-cloud.tsx）。

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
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
import { useProjectStore } from "../stores/project";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorBanner } from "@/components/ui/error-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionCard } from "@/components/ui/section-card";
import { AnalysisConfigPanel } from "@/components/analysis/analysis-config-panel";
import { WordCloud } from "@/components/analysis/word-cloud";
import { WordFrequencyTable } from "@/components/analysis/word-frequency-table";
import { TopicWords } from "@/components/analysis/topic-words";

/** 二级 tab（顺序 = 渲染顺序；默认「词云」= 首屏给整体印象，精确清单在「词频」，配置恒末位） */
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
  /** 已有数据 = 重算时保留旧结果、只给「正在重算…」（初载才出骨架） */
  const hasDataRef = useRef(false);
  const [recomputing, setRecomputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [tab, setTab] = useState<AnalysisTab>("cloud");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<WordKindFilter>("all");

  // 口径参数 → 请求体（camelCase → snake_case 只在这里发生）；对象在 book 不变时保持引用稳定
  const requestBody = useMemo<TextAnalysisReq>(() => toAnalysisRequestBody(book), [book]);
  const requestKey = JSON.stringify(requestBody);
  // 已应用的请求体：口径连续变更只在防抖窗口后应用一次（拖动数字 / 连续加词不刷请求）
  const [appliedBody, setAppliedBody] = useState<TextAnalysisReq>(requestBody);
  const appliedKey = JSON.stringify(appliedBody);

  useEffect(() => {
    if (requestKey === appliedKey) return;
    const timer = setTimeout(() => setAppliedBody(requestBody), ANALYSIS_RECOMPUTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [requestKey, appliedKey, requestBody]);

  // 换书：口径按书存 ⇒ 立即切到新书的配置并重拉（不等防抖；数据也必须换成本书的）
  const previousProjectRef = useRef(projectId);
  useEffect(() => {
    const previous = previousProjectRef.current;
    previousProjectRef.current = projectId;
    if (previous === null || previous === projectId) return; // 首次拿到 id：防抖路径会收敛
    setAppliedBody(toAnalysisRequestBody(book));
  }, [projectId, book]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    if (hasDataRef.current) setRecomputing(true);
    getTextAnalysis(appliedBody)
      .then((res) => {
        hasDataRef.current = true;
        if (!cancelled) setData(res);
      })
      .catch((cause) => {
        // 重算失败保留上一份数据（配置保持用户刚改的值，不回滚）
        if (!cancelled) setError(cause instanceof ApiError ? cause.message : "加载失败，请重试");
      })
      .finally(() => {
        if (!cancelled) setRecomputing(false);
      });
    return () => {
      cancelled = true;
    };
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

  /** 三个数据 tab 共用的状态壳：骨架 / 空态都不落在配置 tab 上 */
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
