// 阅读页（2026-12）：路由 `#/reading`（无选中）/ `#/reading/:chapterId`（单章）。
// 契约：docs/ui/DESIGN.md `reading-page`。
//
// 本页 = 中栏 master-detail 的壳：目录 rail + 阅读列。正文来自
// `GET /api/v1/manuscript/:chapterNodeId/text`（`content_text` 单源），**不读块 JSON、不进保存路径**；
// 目录编号 / 前后章全部消费 shared 与 lib 的既有单源（`numberVisibleOutline`、
// `chapterNeighbors`），页面不另算一套章序。排版偏好（字体 / 纸张）由 T16 接入。
//
// 响应式（<1024px）= 两级互斥：`#/reading` 只显示目录全宽；`#/reading/:id` 只显示正文全宽 +
// 顶部「目录」返回条。桌面无 id → `location.replace` 到第一个可见章（replace 不入历史，
// 窄屏不跳——先看目录）。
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

/** 正文加载失败的文案（404 = 章节不存在 / 已删除；其余按网络 / 服务端失败处理） */
function loadErrorMessage(err: unknown): string {
  return err instanceof ApiError && err.code === "OUTLINE_NODE_NOT_FOUND"
    ? "章节不存在或已删除"
    : "正文加载失败，请重试";
}

export default function Reading({ chapterId }: { chapterId?: string }) {
  const outline = useProjectStore((s) => s.outline);
  const outlineError = useProjectStore((s) => s.outlineError);
  const configLoading = useProjectStore((s) => s.configLoading);
  // 大纲按页加载（页壳持有生命周期；目录不自行发请求）。阅读页不需要统计 ⇒ 不带 metadata
  const { retry } = useOutlineLoader({ withMetadata: false });
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  // 排版偏好 = 与写作面**同一份**（`ai-editor:writing`）：阅读页不新增自己的偏好 / localStorage key
  const { prefs: writingPrefs } = useWritingPrefs();
  // 目录宽度 / 收起态：与写作页共用一份（`ai-editor:writing-rail`；改宽会同时影响写作页，有意复用）
  const {
    layout: railLayout,
    resizing,
    startResize,
    moveResize,
    endResize,
    toggleCollapse,
    toggleDetail,
  } = useWritingRail(isDesktop);

  // 卷折叠 state = 页面 state（session；不写 localStorage，刷新复位、切章不重置）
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

  // ============ 无 id 落点（桌面）============
  // 目标 = 第一个可见章（**不**沿用写作页的「最近打开」——阅读进度不持久化）。
  // replace 不入历史（`navigate` 是 push，会让「阅读 ↔ 其他页」后退打转）；以「当前 hash 已是目标」
  // 作幂等守卫；窄屏不自动跳（先显示目录）。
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

  // ============ 正文（seq + AbortController）============
  // 切章迟到的响应必须丢弃（渲染侧只认当前章）；大纲未就绪 / 坏 id 不发请求
  // （否则坏 chapterId 会先打一次 404）。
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

  // 换章滚到顶部（滚动容器是正文列，不是窗口）
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [chapterId]);

  const loadedText = text !== null && text.chapterId === chapterId ? text.text : null;
  const loadedError =
    error !== null && error.chapterId === chapterId
      ? error.message
      : // 坏 id（不在可见大纲）：不降级成空章文案
        chapterId !== undefined && outline !== null && !chapterExists
        ? "章节不存在或已删除"
        : null;
  // 大纲未就绪时一律按加载中（坏 id 的判定要等树到达）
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

  // 面板开关外端锚定（DESIGN.md §Layout「工作台子栏页头」）：左钮只在最左可见列、右钮只在最右可见列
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
        // 右侧阅读栏收起 = 目录吸收全宽（不写 layout.width）；窄屏全宽同此口径
        width={isDesktop && !detailHidden ? railLayout.width : undefined}
        className={cn(isDesktop && !detailHidden ? undefined : "w-full border-r-0")}
        // 两栏都开时左钮在本 header 的 `leading`；阅读栏收起时左钮隐藏、右钮回到本栏（唯一可见列）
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
            // 桌面端这一帧正在 replace 到第一个可见章；窄屏不会走到这里（无 id = 目录页）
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
    // -m-6 / h-[calc(100%+3rem)]：抵消中栏内容区的 p-6（同写作页外壳，见 DESIGN.md §Layout
    // 「工作台子栏页头」）。拖拽期间根容器禁文本选中。
    <section
      className={cn(
        "-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden",
        resizing && "select-none",
      )}
    >
      {rail}
      {/* 桌面展开态右边界 6px 拖拽手柄；收起态 / 阅读栏收起（目录全宽）不渲染 */}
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
          {/* 窄屏「目录」返回条（32px，滚动区之外） */}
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
