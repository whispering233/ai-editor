import { useEffect, useRef, useState } from "react";
import type { PracticePieceSummary } from "@whispering233/ai-editor-shared";
import { formatRelativeTime, resolveAuthor } from "@whispering233/ai-editor-shared";
import { Button, Skeleton } from "antd";
import { PlusOutlined, RobotOutlined } from "@ant-design/icons";
import { ErrorBanner } from "@/components/ui/error-banner";
import { ApiError, createPracticePiece, getPracticePieces } from "../lib/api";
import {
  FREE_TOPIC_MESSAGE,
  freePracticeStatus,
  freePracticeTopicLabel,
  freePracticeTopicText,
} from "../lib/free-practice";
import { cn } from "../lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { TypeChip } from "@/components/ui/tag-chip";
import { CreatePieceDialog } from "@/components/practice/create-piece-dialog";
import { navigate } from "../hooks/use-route";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useChatStore } from "../stores/chat";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";

export interface FreePieceRowProps {
  piece: PracticePieceSummary;
}

export function FreePieceRow({ piece }: FreePieceRowProps) {
  const topic = freePracticeTopicText(piece.topic);
  return (
    <a
      href={`#/free/${piece.id}`}
      className="flex items-center gap-3 border-b border-border/50 py-2 transition-colors last:border-b-0 hover:bg-muted"
    >
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-sm",
          topic === "" ? "text-muted-foreground" : "text-foreground",
        )}
        title={topic === "" ? undefined : topic}
      >
        {freePracticeTopicLabel(piece.topic)}
      </span>
      <TypeChip className="shrink-0">{freePracticeStatus(piece)}</TypeChip>
      <span className="shrink-0 text-xs text-muted-foreground">
        {formatRelativeTime(piece.updatedAt)}
      </span>
    </a>
  );
}

export interface FreeListProps {
  pieces: PracticePieceSummary[] | null;
}

export function FreeList({ pieces }: FreeListProps) {
  if (pieces === null) return <Skeleton active title={false} paragraph={{ rows: 3 }} />;
  if (pieces.length === 0) {
    return <EmptyState padding="sm">还没有练习篇——新建题目，或让 AI 出一题</EmptyState>;
  }
  return (
    <div>
      {pieces.map((piece) => (
        <FreePieceRow key={piece.id} piece={piece} />
      ))}
    </div>
  );
}

export default function Free() {
  const author = resolveAuthor(useProjectStore((s) => s.config?.authorId ?? null));
  const sendMessage = useChatStore((s) => s.sendMessage);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  const showToast = useUiStore((s) => s.showToast);

  const [pieces, setPieces] = useState<PracticePieceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [creatingTopic, setCreatingTopic] = useState(false);
  const loadedOnceRef = useRef(false);

  useDataRefresh(() => setReloadTick((t) => t + 1));

  useEffect(() => {
    let cancelled = false;
    if (!loadedOnceRef.current) setPieces(null);
    setError(null);
    getPracticePieces()
      .then((res) => {
        if (cancelled) return;
        loadedOnceRef.current = true;
        setPieces(res.pieces);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : "加载失败，请重试");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  function reload(): void {
    setReloadTick((t) => t + 1);
  }

  async function requestAiTopic(): Promise<void> {
    setCreatingTopic(true);
    try {
      const piece = await createPracticePiece({ topic_source: "ai" });
      sendMessage(FREE_TOPIC_MESSAGE, { practice_free_piece_id: piece.id });
      requestFocusInput();
      navigate(`/free/${piece.id}`);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "创建失败，请重试", "error");
    } finally {
      setCreatingTopic(false);
    }
  }

  const disabled = author === null;

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="自由练习"
        controls={
          <span className="ml-auto flex items-center gap-2">
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={disabled}
              onClick={() => setCreateOpen(true)}
            >
              新建题目
            </Button>
            <Button
              icon={<RobotOutlined />}
              loading={creatingTopic}
              disabled={disabled || creatingTopic}
              onClick={() => void requestAiTopic()}
            >
              让 AI 出题
            </Button>
          </span>
        }
      />

      {error !== null && (
        <ErrorBanner
          className="mb-2"
          message={error}
          onRetry={reload}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <FreeList pieces={pieces} />
      </div>

      {createOpen && (
        <CreatePieceDialog
          onOpenChange={(open) => {
            if (!open) setCreateOpen(false);
          }}
          onCreated={reload}
        />
      )}
    </section>
  );
}
