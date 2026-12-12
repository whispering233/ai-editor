import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "antd";
import { ArrowLeftOutlined, EditOutlined } from "@ant-design/icons";
import { EmptyState } from "../components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { PanelHeader } from "../components/ui/panel-header";
import { PanelToggleButton } from "../components/ui/panel-toggle-button";
import { ReadingToc } from "../components/reading/reading-toc";
import { ResizeHandle } from "../components/ui/resize-handle";
import { toWritingCssVars, useWritingPrefs } from "../hooks/use-writing-prefs";
import { useMediaQuery } from "../hooks/use-media-query";
import { useOutlineLoader } from "../hooks/use-outline-loader";
import { useWritingRail } from "../hooks/use-writing-rail";
import { ApiError, getManuscriptText } from "../lib/api";
import { chapterNeighbors, formatTextLength } from "../lib/manuscript";
import { buildReadingToc, readingViewState } from "../lib/reading";
import { skeletonClass } from "../lib/styles";
import { cn } from "../lib/utils";
import { useProjectStore } from "../stores/project";

function loadErrorMessage(err: unknown): string {
  return err instanceof ApiError && err.code === "OUTLINE_NODE_NOT_FOUND"
    ? "章节不存在或已删除"
    : "正文加载失败，请重试";
}

export default function Reading({ chapterId }: { chapterId?: string }) {
  const outline = useProjectStore((s) => s.outline);
  const outlineError = useProjectStore((s) => s.outlineError);
  const configLoading = useProjectStore((s) => s.configLoading);
  const { retry } = useOutlineLoader({ withMetadata: false });
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const { prefs: writingPrefs } = useWritingPrefs();
  const {
    layout: railLayout,
    resizing,
    startResize,
    moveResize,
    endResize,
    toggleCollapse,
    toggleDetail,
  } = useWritingRail(isDesktop);

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const toggleVolume = useCallback((volumeId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(volumeId)) next.delete(volumeId);
      else next.add(volumeId);
      return next;
    });
  }, []);

  const toc = useMemo(() => buildReadingToc(outline), [outline]);
  const chapterIndex = useMemo(
    () => new Map(toc.chapters.map((chapter) => [chapter.id, chapter])),
    [toc],
  );
  const current = chapterId === undefined ? null : (chapterIndex.get(chapterId) ?? null);
  const chapterExists = current !== null;
  const firstChapterId = toc.chapters[0]?.id ?? null;
  const outlineFailed = outline === null && outlineError !== null;

  const landingTarget =
    chapterId === undefined && isDesktop && !configLoading && outline !== null
      ? firstChapterId
      : null;
  useEffect(() => {
    if (landingTarget === null) return;
    const targetHash = `#/reading/${landingTarget}`;
    if (window.location.hash === targetHash) return;
    window.location.replace(targetHash);
  }, [landingTarget]);

  const requestId = chapterExists ? (chapterId ?? null) : null;
  const [text, setText] = useState<{ chapterId: string; text: string } | null>(null);
  const [error, setError] = useState<{ chapterId: string; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);
  useEffect(() => {
    const seq = ++seqRef.current;
    if (requestId === null) {
      setText(null);
      setError(null);
      setLoading(false);
      return;
    }
    const abort = new AbortController();
    setLoading(true);
    setError(null);
    setText(null);
    getManuscriptText(requestId, abort.signal).then(
      (res) => {
        if (seqRef.current !== seq) return;
        setText({ chapterId: requestId, text: res.text });
        setLoading(false);
      },
      (err: unknown) => {
        if (seqRef.current !== seq || abort.signal.aborted) return;
        setError({ chapterId: requestId, message: loadErrorMessage(err) });
        setLoading(false);
      },
    );
    return () => abort.abort();
  }, [requestId]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [chapterId]);

  const loadedText = text !== null && text.chapterId === chapterId ? text.text : null;
  const loadedError =
    error !== null && error.chapterId === chapterId
      ? error.message
      :
        chapterId !== undefined && outline !== null && !chapterExists
        ? "章节不存在或已删除"
        : null;
  const view = readingViewState({
    loading: loading || (chapterId !== undefined && outline === null),
    error: loadedError,
    text: loadedText,
  });

  const neighbors =
    chapterId !== undefined && chapterExists
      ? chapterNeighbors(outline, chapterId)
      : { prev: null, next: null };
  const charCount = loadedText?.length ?? null;
  const charLabel = charCount === null ? null : formatTextLength(charCount);

  const railCollapsed = isDesktop && railLayout.collapsed;
  const detailHidden = isDesktop && !railCollapsed && railLayout.detailCollapsed;
  const railToggle = isDesktop ? (
    <PanelToggleButton
      side="left"
      collapsed={railCollapsed}
      label="目录"
      onToggle={toggleCollapse}
    />
  ) : undefined;
  const detailToggle = isDesktop ? (
    <PanelToggleButton
      side="right"
      collapsed={railLayout.detailCollapsed}
      label="阅读栏"
      onToggle={toggleDetail}
    />
  ) : undefined;

  const showRail = !railCollapsed && (isDesktop || chapterId === undefined);
  const showDetail = chapterId !== undefined ? !detailHidden : isDesktop && !detailHidden;
  const rail =
    showRail ? (
      <ReadingToc
        toc={toc}
        selectedId={chapterId ?? null}
        collapsed={collapsed}
        onToggleVolume={toggleVolume}
        loading={outline === null}
        error={!isDesktop && outlineFailed ? "大纲加载失败，目录暂不可用" : null}
        onRetry={retry}
        width={isDesktop && !detailHidden ? railLayout.width : undefined}
        className={cn(isDesktop && !detailHidden ? undefined : "w-full border-r-0")}
        leading={!detailHidden ? railToggle : undefined}
        actions={detailHidden ? detailToggle : undefined}
      />
    ) : null;

  const bodySkeleton = (
    <div className="space-y-2 rounded-md border border-border p-3">
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          className={cn(skeletonClass, "h-4")}
          style={{ width: `${95 - i * 10}%` }}
        />
      ))}
    </div>
  );

  const emptyChapters = (
    <EmptyState action={<Button href="#/outline">去大纲新建第一卷</Button>}>
      还没有可读的章节
    </EmptyState>
  );

  let bodyContent: React.ReactNode = null;
  if (chapterId === undefined) {
    bodyContent = (
      <section className="flex min-h-0 flex-1 flex-col">
        <PanelHeader
          title="阅读"
          leading={railCollapsed ? railToggle : undefined}
          actions={!railCollapsed ? detailToggle : undefined}
          className="mb-4 -mx-6"
          insetClassName="px-6"
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {outline === null ? (
            outlineFailed ? (
              <ErrorBanner message="大纲加载失败，章节目录暂不可用" onRetry={retry} />
            ) : (
              bodySkeleton
            )
          ) : toc.chapters.length === 0 ? (
            emptyChapters
          ) : (
            bodySkeleton
          )}
        </div>
      </section>
    );
  } else {
    bodyContent = (
      <section className="flex min-h-0 flex-1 flex-col">
        <PanelHeader
          title={current?.title ?? "阅读"}
          leading={railCollapsed ? railToggle : undefined}
          meta={
            current === null ? undefined : (
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {current.label}
                {charLabel !== null && <span className="tabular-nums"> · {charLabel}</span>}
              </span>
            )
          }
          actions={
            <>
              {chapterExists && (
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  href={`#/writing/${chapterId}`}
                  aria-label="写这一章"
                  title="写这一章"
                  icon={<EditOutlined />}
                />
              )}
              {!railCollapsed ? detailToggle : undefined}
            </>
          }
          className="mb-4 -mx-6"
          insetClassName="px-6"
        />
        <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {view.kind === "loading" ? (
            bodySkeleton
          ) : view.kind === "error" ? (
            <ErrorBanner
              message={view.message}
              actions={<Button href="#/reading">返回目录</Button>}
            />
          ) : (
            <article
              className="reading-surface mx-auto w-full max-w-[38em] px-2 py-4"
              style={toWritingCssVars(writingPrefs)}
              data-writing-paper={writingPrefs.paperTexture}
            >
              {view.kind === "empty" && (
                <p className="text-sm text-muted-foreground">这一章还没有正文</p>
              )}
              {view.kind === "content" && view.blocks.map((block, index) =>
                block.kind === "heading" ? (
                  <h2
                    key={index}
                    className={cn(
                      "mb-3 font-semibold first:mt-0",
                      block.level <= 2 ? "mt-6 text-xl" : "mt-4 text-base",
                    )}
                  >
                    {block.text}
                  </h2>
                ) : (
                  <p key={index} className="mb-4 text-base leading-7">
                    {block.text}
                  </p>
                ),
              )}
              <div className="mt-8 flex items-center justify-between gap-3 border-t border-border pt-4">
                {neighbors.prev === null ? (
                  <Button disabled>上一章</Button>
                ) : (
                  <Button href={`#/reading/${neighbors.prev.chapter.id}`}>上一章</Button>
                )}
                {neighbors.next === null ? (
                  <Button disabled>下一章</Button>
                ) : (
                  <Button href={`#/reading/${neighbors.next.chapter.id}`}>下一章</Button>
                )}
              </div>
            </article>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      className={cn(
        "-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden",
        resizing && "select-none",
      )}
    >
      {rail}
      {isDesktop && !railCollapsed && !detailHidden && (
        <ResizeHandle
          label="调整目录宽度"
          active={resizing}
          onStart={startResize}
          onMove={moveResize}
          onEnd={endResize}
        />
      )}
      {showDetail && bodyContent !== null && (
        <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col p-6", isDesktop && "pt-0")}>
          {!isDesktop && chapterId !== undefined && (
            <a
              href="#/reading"
              className="flex h-8 shrink-0 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftOutlined className="text-xs" />
              目录
            </a>
          )}
          {bodyContent}
        </div>
      )}
    </section>
  );
}
