// 项目概览页的「继续写作」卡：目标章（标题 + 章号徽标 + 本章字数 + [去写作]）+ 阅读进度链接。
// 契约 = `docs/ui/DESIGN.md` §「项目概览页」。
//
// 章的选择不在本组件里判定：`chapter` 由页面经 `lib/overview.ts` 的 `continueWritingInfo` 派生，
// 那条链路的目标解析单源 = `lib/writing.ts` 的 `resolveWritingTarget`。
// 两个出口（去写作 / 阅读进度）都先过一次离开确认（`guarded-exit.ts`）。
import { Button } from "antd";
import type { MouseEvent } from "react";
import { TypeChip } from "@/components/ui/tag-chip";
import { SectionCard } from "@/components/ui/section-card";
import { ErrorBanner } from "@/components/ui/error-banner";
import { skeletonClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { formatTextLength } from "@/lib/manuscript";
import { isPlainLeftClick } from "@/lib/click";
import { navigate } from "@/hooks/use-route";
import { useUiStore } from "@/stores/ui";
import type { OverviewChapterInfo } from "@/lib/overview";
import { leaveAfterConfirm } from "./guarded-exit";

/** 行内链接（inline-link 口径：无描边、hover 下划线；字色 = 正文链接蓝 `text-link`，
 * 与全站其余「UI 文案里的逃生入口」同源，`design-discipline.test.ts` 的 `link-shell` 禁止墨色链接） */
const INLINE_LINK_CLASS = "text-link hover:underline";

export interface ContinueWritingCardProps {
  /** 目标章（null = 没有可写的章 / 大纲不可用） */
  chapter: OverviewChapterInfo | null;
  /** 阅读进度（`config.currentPosition` 派生；null = 未设置） */
  readingProgress: { id: string; label: string } | null;
  /** 大纲仍在首拉（骨架态） */
  loading: boolean;
  /** 大纲首拉失败（store 的 loadOutline 静默吞错，页面以 attempted 标记告知） */
  failed: boolean;
  /** 失败重试（重置页面首拉标记，让加载 effect 再跑一次） */
  onRetry: () => void;
}

export function ContinueWritingCard({
  chapter,
  readingProgress,
  loading,
  failed,
  onRetry,
}: ContinueWritingCardProps) {
  const setFocusOutlineNode = useUiStore((s) => s.setFocusOutlineNode);

  /** 阅读进度：先设跨页定位目标再跳大纲（与页头「阅读进度」同一口径），全程过离开确认 */
  function openReadingProgress(event: MouseEvent<HTMLAnchorElement>, id: string): void {
    // 修饰键 / 中键 = 浏览器原生新标签页，不拦也不问
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    leaveAfterConfirm(() => {
      setFocusOutlineNode(id);
      navigate(`/outline/${id}`);
    });
  }

  return (
    <SectionCard title="继续写作">
      {loading ? (
        <div className="space-y-2">
          <div className={cn(skeletonClass, "h-5 w-3/5")} />
          <div className={cn(skeletonClass, "h-4 w-1/3")} />
        </div>
      ) : failed ? (
        <ErrorBanner message="大纲加载失败" onRetry={onRetry} />
      ) : chapter === null ? (
        <p className="text-sm text-muted-foreground">
          大纲里还没有可写的章 ·{" "}
          <a
            href="#/outline"
            className={INLINE_LINK_CLASS}
            onClick={(event) => {
              if (!isPlainLeftClick(event)) return;
              event.preventDefault();
              leaveAfterConfirm(() => navigate("/outline"));
            }}
          >
            去大纲新建
          </a>
        </p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-base font-semibold text-foreground" title={chapter.title}>
              {chapter.title}
            </span>
            {chapter.label !== "" && (
              <TypeChip tone="soft" className="shrink-0 justify-center tabular-nums">
                {chapter.label}
              </TypeChip>
            )}
          </div>
          <div className="mt-2 flex items-center gap-2">
            {/* 字数 = `metadata.textLength`（大纲树带统计口径）；0 字不显示（同一口径 = formatTextLength） */}
            <span className="text-xs tabular-nums text-muted-foreground">
              {formatTextLength(chapter.textLength) ?? ""}
            </span>
            <Button
              size="small"
              className="ml-auto"
              onClick={() => leaveAfterConfirm(() => navigate(`/writing/${chapter.id}`))}
            >
              去写作
            </Button>
          </div>
        </>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        {readingProgress === null ? (
          <>
            未设置阅读进度 ·{" "}
            <a
              href="#/outline"
              className={INLINE_LINK_CLASS}
              onClick={(event) => {
                if (!isPlainLeftClick(event)) return;
                event.preventDefault();
                leaveAfterConfirm(() => navigate("/outline"));
              }}
            >
              去大纲设进度
            </a>
          </>
        ) : (
          <>
            阅读进度：
            <a
              href={`#/outline/${readingProgress.id}`}
              className={INLINE_LINK_CLASS}
              title="到大纲查看这一章"
              onClick={(event) => openReadingProgress(event, readingProgress.id)}
            >
              {readingProgress.label}
            </a>
          </>
        )}
      </p>
    </SectionCard>
  );
}
