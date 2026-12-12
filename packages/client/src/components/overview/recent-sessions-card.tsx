import { Button } from "antd";
import { formatRelativeTime } from "@whispering233/ai-editor-shared";
import { SectionCard } from "@/components/ui/section-card";
import { ErrorBanner } from "@/components/ui/error-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { skeletonClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat";
import type { OverviewSessionItem } from "@/lib/overview";
import { leaveAfterConfirm } from "./guarded-exit";

export interface RecentSessionsCardProps {
  items: OverviewSessionItem[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

export function RecentSessionsCard({ items, loading, error, onRetry }: RecentSessionsCardProps) {
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);

  function startNewChat(): void {
    leaveAfterConfirm(() => setCurrentSession(null));
  }

  return (
    <SectionCard title="最近会话">
      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn(skeletonClass, "h-8 rounded-md")} />
          ))}
        </div>
      ) : error ? (
        <ErrorBanner layout="stack" message="会话加载失败" onRetry={onRetry} />
      ) : items.length === 0 ? (
        <EmptyState padding="sm" action={<Button size="small" onClick={startNewChat}>开始新对话</Button>}>
          还没有会话，和 AI 聊聊设定吧
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y divide-hairline-soft rounded-lg border border-border">
            {items.map((session) => (
              <li key={session.id}>
                <button
                  type="button"
                  title={session.text === "" ? "空会话" : session.text}
                  onClick={() => leaveAfterConfirm(() => setCurrentSession(session.id))}
                  className={cn(
                    "flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-muted",
                    currentSessionId === session.id &&
                      "bg-primary/10 ring-1 ring-primary/30 ring-inset",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                    {session.text === "" ? "（空会话）" : session.text}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {formatRelativeTime(session.updatedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <Button size="small" onClick={startNewChat}>
              开始新对话
            </Button>
          </div>
        </>
      )}
    </SectionCard>
  );
}
