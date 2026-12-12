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

const INLINE_LINK_CLASS = "text-link hover:underline";

export interface ContinueWritingCardProps {
  chapter: OverviewChapterInfo | null;
  readingProgress: { id: string; label: string } | null;
  loading: boolean;
  failed: boolean;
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

  function openReadingProgress(event: MouseEvent<HTMLAnchorElement>, id: string): void {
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
