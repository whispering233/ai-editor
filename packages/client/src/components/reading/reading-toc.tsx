// 阅读页目录 rail（契约 = docs/ui/DESIGN.md `reading-page`）。
//
// **纯 presenter**：行数据由页面经 `lib/reading.ts` 派生，折叠 state 由页面持有；本组件不发请求、
// 不做结构编辑（无新建 / 改名 / 删除 / 拖拽——结构编辑唯一入口仍是大纲树）。与写作页 `ChapterRail`
// 的差别是有意收窄的：无字数 / 今日目标 / 搜索行 / 伏笔块。
import { RightOutlined } from "@ant-design/icons";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { skeletonClass } from "../../lib/styles";
import { cn } from "../../lib/utils";
import type { ReadingToc as ReadingTocData, ReadingTocChapter } from "../../lib/reading";
import { PanelHeader } from "../ui/panel-header";

export interface ReadingTocProps {
  toc: ReadingTocData;
  /** 当前选中章 id（路由已解析；未选中 = null） */
  selectedId: string | null;
  /** 折叠的卷 id 集合（页面 state，刷新复位、切章不重置） */
  collapsed: Set<string>;
  onToggleVolume: (volumeId: string) => void;
  /** 大纲加载中 / 失败时保持骨架（不显示「还没有章节」） */
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** 展开态宽度（px）；不传 = 不设内联宽（窄屏全宽走 className） */
  width?: number;
  className?: string;
  /** 标题行最左的面板开关（详情列可见时 = 左钮） */
  leading?: ReactNode;
  /** 标题行右端的操作组（详情收起时 = 右钮，此时本栏是全宽唯一可见列） */
  actions?: ReactNode;
}

/** 章行（选中 = `aria-current="page"` + 底色） */
function chapterRowClass(selected: boolean): string {
  return cn(
    "flex h-8 items-center gap-2 rounded-md pl-2 pr-2 text-sm transition-colors",
    selected
      ? "bg-accent text-foreground"
      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
  );
}

export function ReadingToc({
  toc,
  selectedId,
  collapsed,
  onToggleVolume,
  loading,
  error,
  onRetry,
  width,
  className,
  leading,
  actions,
}: ReadingTocProps) {
  const hasChapters = toc.chapters.length > 0;

  function renderChapter(chapter: ReadingTocChapter) {
    const selected = chapter.id === selectedId;
    return (
      <a
        key={chapter.id}
        href={`#/reading/${chapter.id}`}
        aria-current={selected ? "page" : undefined}
        className={chapterRowClass(selected)}
      >
        <span className="w-14 shrink-0 text-xs tabular-nums">{chapter.label}</span>
        <span className="min-w-0 truncate">{chapter.title}</span>
      </a>
    );
  }

  return (
    <aside
      style={width === undefined ? undefined : { width }}
      className={cn(
        "flex min-h-0 shrink-0 flex-col border-r border-border",
        className,
      )}
    >
      <PanelHeader title="目录" leading={leading} actions={actions} className="mb-0" />
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {loading ? (
          <div className="space-y-2 px-1">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className={cn(skeletonClass, "h-6")} />
            ))}
          </div>
        ) : error !== null && error !== undefined ? (
          <ErrorBanner message={error} onRetry={onRetry} />
        ) : !hasChapters ? (
          <EmptyState padding="sm">还没有可读的章节</EmptyState>
        ) : (
          <div className="flex flex-col gap-0.5">
            {toc.rootChapters.map((chapter) => renderChapter(chapter))}
            {toc.volumes.map((volume) => {
              const isCollapsed = collapsed.has(volume.id);
              return (
                <div key={volume.id} className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => onToggleVolume(volume.id)}
                    aria-expanded={!isCollapsed}
                    className="flex h-8 w-full items-center gap-1 rounded-md pl-2 pr-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                  >
                    <RightOutlined
                      className={cn("text-xs transition-transform", !isCollapsed && "rotate-90")}
                    />
                    <span className="min-w-14 shrink-0 text-xs tabular-nums">
                      {volume.label}
                    </span>
                    <span className="min-w-0 truncate">{volume.title}</span>
                  </button>
                  {!isCollapsed && volume.chapters.map((chapter) => renderChapter(chapter))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
