// 人物详情第五 tab「正文提及」的展示层（只读派生；契约 = docs/ui/DESIGN.md `character-workbench`）
//
// 数据由容器 `CharacterDetail` 拉取（页头元信息与 tab 共用同一份响应）；本组件不请求、不缓存。
import { Button } from "antd";
import { MIN_ENTITY_WORD_LENGTH, type CharacterMentionsRes } from "@whispering233/ai-editor-shared";
import { ErrorBanner } from "../ui/error-banner";
import { skeletonClass } from "../../lib/styles";
import { cn } from "../../lib/utils";

export interface CharacterMentionsProps {
  data: CharacterMentionsRes | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  onRetry: () => void;
  onLoadMore: () => void;
  onOpenChapter: (chapterId: string) => void;
}

function LoadingRows() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className={cn(skeletonClass, "h-16")} />
      ))}
    </div>
  );
}

export function CharacterMentions({
  data,
  loading,
  loadingMore,
  error,
  onRetry,
  onLoadMore,
  onOpenChapter,
}: CharacterMentionsProps) {
  if (loading && data === null) return <LoadingRows />;
  if (error !== null && data === null) {
    return <ErrorBanner message={error} onRetry={onRetry} />;
  }
  if (data === null) return null;

  if (!data.indexable) {
    return (
      <p className="text-sm text-muted-foreground">
        名称不足 {MIN_ENTITY_WORD_LENGTH} 字，未建立提及索引。
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground tabular-nums">
        出场 {data.totalChapters} 章 · 共 {data.totalMentions} 次
      </p>
      {error !== null && <ErrorBanner message={error} onRetry={onRetry} />}
      {data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">正文里还没有出现这个人物。</p>
      ) : (
        <ul className="flex flex-col">
          {data.items.map((item) => (
            <li key={item.chapterId}>
              <button
                type="button"
                onClick={() => onOpenChapter(item.chapterId)}
                className="flex w-full flex-col gap-1 border-b border-border/60 px-2 py-2 text-left last:border-b-0 hover:bg-accent"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {item.chapterLabel}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm">{item.chapterTitle}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {item.count} 次
                  </span>
                </span>
                {item.snippets.map((snippet) => (
                  <span
                    key={snippet}
                    title={snippet}
                    className="line-clamp-2 text-xs text-muted-foreground"
                  >
                    {snippet}
                  </span>
                ))}
              </button>
            </li>
          ))}
        </ul>
      )}
      {data.hasMore && (
        <Button size="small" loading={loadingMore} onClick={onLoadMore} className="self-start">
          加载更多
        </Button>
      )}
    </div>
  );
}