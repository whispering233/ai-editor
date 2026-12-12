import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "antd";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { PanelToggleButton } from "../components/ui/panel-toggle-button";
import { ChapterEditor } from "../components/manuscript/chapter-editor";
import { ChapterRail } from "../components/writing/chapter-rail";
import { EmptyState } from "../components/ui/empty-state";
import { PanelHeader } from "../components/ui/panel-header";
import { ResizeHandle } from "../components/ui/resize-handle";
import { useElementWidth } from "../hooks/use-element-width";
import { useMediaQuery } from "../hooks/use-media-query";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useOutlineLoader } from "../hooks/use-outline-loader";
import { useWritingGoal } from "../hooks/use-writing-goal";
import { useWritingProgress } from "../hooks/use-writing-progress";
import { useWritingRail } from "../hooks/use-writing-rail";
import { useEntityDirectory } from "../hooks/use-entity-directory";
import { useEntityHighlightPrefs } from "../hooks/use-entity-highlight-prefs";
import { useWritingSessionStore } from "../stores/writing-session";
import {
  getExpectedHooks,
  getWrittenUnresolvedHooks,
  type ExpectedHookItem,
  type WrittenUnresolvedHookItem,
} from "../lib/api";
import { skeletonClass } from "../lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import { cn } from "../lib/utils";
import { shouldRefreshProgress, writingProgressMeta } from "../lib/writing-progress";
import {
  buildWritingRailRows,
  loadedForCurrentChapter,
  readLastOpenedChapter,
  resolveWritingTarget,
  writeLastOpenedChapter,
  type LoadedChapterList,
} from "../lib/writing";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";

export default function Writing({ chapterId }: { chapterId?: string }) {
  const outline = useProjectStore((s) => s.outline);
  const outlineError = useProjectStore((s) => s.outlineError);
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const patchChapterMetadata = useProjectStore((s) => s.patchChapterMetadata);
  const projectId = config?.id ?? null;
  const { retry } = useOutlineLoader({ withMetadata: true });
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const focusMode = useUiStore((s) => s.focusMode);
  const [pageRef, middleWidth] = useElementWidth<HTMLElement>();
  const {
    layout: railLayout,
    width: railWidth,
    resizing,
    startResize,
    moveResize,
    endResize,
    toggleCollapse: toggleRailCollapse,
    toggleDetail: toggleRailDetail,
  } = useWritingRail(isDesktop, middleWidth);

  const { prefs: entityHighlightPrefs } = useEntityHighlightPrefs();
  const entityDirectory = useEntityDirectory(entityHighlightPrefs.enabled);

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const toggleVolume = useCallback((volumeId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(volumeId)) next.delete(volumeId);
      else next.add(volumeId);
      return next;
    });
  }, []);

  const rows = useMemo(() => buildWritingRailRows(outline), [outline]);
  const hasChapterRows = rows.some((row) => row.kind === "chapter");
  const chapterExists =
    chapterId !== undefined &&
    rows.some((row) => row.kind === "chapter" && row.id === chapterId);

  const [expectedHooksData, setExpectedHooksData] =
    useState<LoadedChapterList<ExpectedHookItem> | null>(null);
  const [writtenUnresolvedData, setWrittenUnresolvedData] =
    useState<LoadedChapterList<WrittenUnresolvedHookItem> | null>(null);
  const [expectedCollapsed, setExpectedCollapsed] = useState(false);
  const railHooksSeq = useRef(0);
  const reloadRailHooks = useCallback(() => {
    const seq = ++railHooksSeq.current;
    if (chapterId === undefined || !chapterExists) {
      setExpectedHooksData(null);
      setWrittenUnresolvedData(null);
      return;
    }
    getExpectedHooks(chapterId).then(
      (res) => {
        if (railHooksSeq.current === seq) setExpectedHooksData({ chapterId, items: res.items });
      },
      () => {
        if (railHooksSeq.current === seq) setExpectedHooksData(null);
      },
    );
    getWrittenUnresolvedHooks().then(
      (res) => {
        if (railHooksSeq.current === seq) setWrittenUnresolvedData({ chapterId, items: res.items });
      },
      () => {
        if (railHooksSeq.current === seq) setWrittenUnresolvedData(null);
      },
    );
  }, [chapterId, chapterExists]);
  useEffect(reloadRailHooks, [reloadRailHooks]);
  useDataRefresh(reloadRailHooks);
  const toggleExpected = useCallback(() => setExpectedCollapsed((prev) => !prev), []);

  const { preference: goalPreference } = useWritingGoal(projectId);
  const recordSave = useWritingSessionStore((s) => s.recordSave);
  const [progressTick, setProgressTick] = useState(0);
  const { stats: progressStats } = useWritingProgress({
    enabled: projectId !== null && goalPreference.enabled,
    tick: progressTick,
    projectId,
  });
  const lastProgressRefreshAt = useRef<number | null>(null);
  const progressMeta = writingProgressMeta(progressStats, goalPreference);

  const outlineFailed = outline === null && outlineError !== null;

  const lastOpenedId = readLastOpenedChapter(projectId);
  const writingTarget =
    chapterId !== undefined || !isDesktop || configLoading
      ? null
      : resolveWritingTarget(outline, lastOpenedId);
  const targetPending = outline === null || configLoading || writingTarget !== null;

  useEffect(() => {
    if (chapterId === undefined || !chapterExists || projectId === null) return;
    writeLastOpenedChapter(projectId, chapterId);
  }, [chapterId, chapterExists, projectId]);

  useEffect(() => {
    if (chapterId !== undefined || !isDesktop || writingTarget === null) return;
    const targetHash = `#/writing/${writingTarget}`;
    if (window.location.hash === targetHash) return;
    window.location.replace(targetHash);
  }, [chapterId, isDesktop, writingTarget]);

  const railCollapsed = isDesktop && railLayout.collapsed;
  const detailHidden = isDesktop && !focusMode && !railCollapsed && railLayout.detailCollapsed;

  const railToggle =
    isDesktop && !focusMode ? (
      <PanelToggleButton
        side="left"
        collapsed={railCollapsed}
        label="卷章导航栏"
        onToggle={toggleRailCollapse}
      />
    ) : undefined;
  const detailToggle =
    isDesktop && !focusMode ? (
      <PanelToggleButton
        side="right"
        collapsed={railLayout.detailCollapsed}
        label="右侧详情"
        onToggle={toggleRailDetail}
      />
    ) : undefined;

  const rail =
    !focusMode && (isDesktop || chapterId === undefined) && !railCollapsed ? (
      <ChapterRail
        rows={rows}
        outline={outline}
        selectedId={chapterId ?? null}
        collapsed={collapsed}
        onToggleVolume={toggleVolume}
        loading={outline === null}
        error={!isDesktop && outlineFailed ? "大纲加载失败，章节目录暂不可用" : null}
        onRetry={retry}
        meta={
          progressMeta === null ? undefined : (
            <span
              className={cn(
                "min-w-0 truncate text-xs tabular-nums",
                progressMeta.reached ? "text-primary" : "text-muted-foreground",
              )}
            >
              {progressMeta.text}
              {progressMeta.reached && <span aria-hidden> ✓</span>}
            </span>
          )
        }
        width={isDesktop && !detailHidden ? railWidth : undefined}
        className={isDesktop && !detailHidden ? undefined : "w-full border-r-0"}
        leading={!detailHidden ? railToggle : undefined}
        detailCollapsed={isDesktop ? railLayout.detailCollapsed : undefined}
        onToggleDetail={detailHidden ? toggleRailDetail : undefined}
        expectedHooks={loadedForCurrentChapter(expectedHooksData, chapterId)}
        expectedCollapsed={expectedCollapsed}
        onToggleExpected={toggleExpected}
        writtenUnresolved={loadedForCurrentChapter(writtenUnresolvedData, chapterId)}
      />
    ) : null;

  const outlineFailureBanner = (
    <ErrorBanner className="shrink-0" message="大纲加载失败，章节目录暂不可用" onRetry={retry} />
  );

  let bodyContent: ReactNode = null;
  const bodySkeleton = (
    <div className="space-y-2 rounded-md border border-border p-3">
      {Array.from({ length: 5 }, (_, i) => (
        <div
          key={i}
          className={cn(skeletonClass, "h-5")}
          style={{ width: `${92 - i * 12}%` }}
        />
      ))}
    </div>
  );
  if (chapterId !== undefined) {
    if (outline === null) {
      bodyContent = (
        <section className="flex min-h-0 flex-1 flex-col">
          <PanelHeader
            title="写作"
            leading={railCollapsed ? railToggle : undefined}
            actions={!railCollapsed ? detailToggle : undefined}
            className="mb-4 -mx-6"
            insetClassName="px-6"
          />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {outlineFailed ? (
              outlineFailureBanner
            ) : (
              bodySkeleton
            )}
          </div>
        </section>
      );
    } else if (!chapterExists) {
      bodyContent = (
        <section className="flex min-h-0 flex-1 flex-col">
          <PanelHeader
            title="写作"
            leading={railCollapsed ? railToggle : undefined}
            actions={!railCollapsed ? detailToggle : undefined}
            className="mb-4 -mx-6"
            insetClassName="px-6"
          />
          <ErrorBanner
            message="章节不存在或已删除"
            actions={<Button href="#/writing">返回章节目录</Button>}
          />
        </section>
      );
    } else {
      bodyContent = (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ChapterEditor
            key={chapterId}
            outline={outline}
            chapterId={chapterId}
            basePath="/writing"
            headerLeading={railCollapsed ? railToggle : undefined}
            headerActions={!railCollapsed ? detailToggle : undefined}
            entityDirectory={entityDirectory.items}
            onSaved={({ charCount, updatedAt }) => {
              recordSave();
              patchChapterMetadata(chapterId, {
                textLength: charCount,
                documentUpdatedAt: updatedAt,
              });
              const now = Date.now();
              if (shouldRefreshProgress(lastProgressRefreshAt.current, now)) {
                lastProgressRefreshAt.current = now;
                setProgressTick((tick) => tick + 1);
              }
            }}
          />
        </div>
      );
    }
  } else if (isDesktop) {
    bodyContent = (
      <section className="flex min-h-0 flex-1 flex-col">
        <PanelHeader
          title="写作"
          leading={railCollapsed ? railToggle : undefined}
          actions={!railCollapsed ? detailToggle : undefined}
          className="mb-4 -mx-6"
          insetClassName="px-6"
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {outline === null ? (
            outlineFailed ? outlineFailureBanner : bodySkeleton
          ) : targetPending ? (
            bodySkeleton
          ) : !hasChapterRows ? (
            <EmptyState action={<Button href="#/outline">去大纲新建第一卷</Button>}>
              还没有章节
            </EmptyState>
          ) : (
            <EmptyState padding="sm">
              {railCollapsed
                ? "从页头左侧展开卷章导航栏，选择一章开始写作"
                : "从左侧选择一章开始写作"}
            </EmptyState>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      ref={pageRef}
      className={cn(
        "-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden",
        resizing && "select-none",
      )}
    >
      {rail}
      {!focusMode && isDesktop && !railCollapsed && !detailHidden && (
        <ResizeHandle
          label="调整卷章导航栏宽度"
          active={resizing}
          onStart={startResize}
          onMove={moveResize}
          onEnd={endResize}
        />
      )}
      {bodyContent !== null && !detailHidden && (
        <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col p-6", isDesktop && "pt-0")}>
          {!isDesktop && chapterId !== undefined && !focusMode && (
            <a
              href="#/writing"
              className="flex h-8 shrink-0 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftOutlined className="text-xs" />
              章节目录
            </a>
          )}
          {bodyContent}
        </div>
      )}
    </section>
  );
}
