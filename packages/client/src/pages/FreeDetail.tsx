import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PracticePieceDetail } from "@whispering233/ai-editor-shared";
import { MAX_PRACTICE_DRAFT_CHARS } from "@whispering233/ai-editor-shared";
import { Button, Input, Skeleton } from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import { ApiError, deletePracticePiece, getPracticePiece } from "../lib/api";
import {
  FREE_REVIEW_MESSAGE,
  FREE_TOPIC_MESSAGE,
  freePracticeSignalPieceId,
  freePracticeTopicText,
  freePracticeTopicTitle,
  saveFreeDraft,
  shouldRefreshFreePiece,
} from "../lib/free-practice";
import { formatTextLength } from "../lib/manuscript";
import { canRequestPracticeReview } from "../lib/practice";
import { useSaveShortcut } from "../lib/save-shortcut";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import { ErrorBanner } from "@/components/ui/error-banner";
import { PageHeader } from "@/components/ui/page-header";
import { SaveStatus, type SaveState } from "@/components/ui/save-status";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "../components/outline/dialogs";
import { FeedbackCardView } from "./PracticeDetail";
import { navigate } from "../hooks/use-route";
import {
  useWritingPrefs,
  toWritingTypeCssVars,
  type WritingPrefs,
} from "../hooks/use-writing-prefs";
import { useChatStore } from "../stores/chat";
import { useUiStore } from "../stores/ui";

const DRAFT_MIN_ROWS = 12;

const DRAFT_TEXTAREA_STYLE = {
  fontFamily: "var(--writing-font)",
  fontSize: "var(--writing-font-size)",
  lineHeight: "var(--writing-line-height)",
} as const;

export interface FreePieceSectionsProps {
  detail: PracticePieceDetail;
  draft: string;
  onDraftChange: (value: string) => void;
  writingPrefs: WritingPrefs;
  saveState: SaveState;
  savedAt: Date | null;
  saveError: string | null;
  onSave: () => void;
  canReview: boolean;
  streaming: boolean;
  onRequestReview: () => void;
  onRequestTopic: () => void;
}

export function FreePieceSections({
  detail,
  draft,
  onDraftChange,
  writingPrefs,
  saveState,
  savedAt,
  saveError,
  onSave,
  canReview,
  streaming,
  onRequestReview,
  onRequestTopic,
}: FreePieceSectionsProps) {
  const topic = freePracticeTopicText(detail.topic);
  const brief = freePracticeTopicText(detail.brief);
  return (
    <div className="flex flex-col gap-4">
      <SectionCard title="题目">
        {topic === "" ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">
              这一篇还没有题目——让 AI 出一题，题目写好会显示在这里
            </p>
            <span>
              <Button disabled={streaming} onClick={onRequestTopic}>
                让 AI 出题
              </Button>
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm whitespace-pre-wrap text-foreground">{topic}</p>
            {brief !== "" && (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">写作要求</span>
                <p className="text-sm whitespace-pre-wrap text-foreground">{brief}</p>
              </div>
            )}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="我的稿"
        action={
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">{formatTextLength(draft.length) ?? "0 字"}</span>
              <SaveStatus state={saveState} savedAt={savedAt} />
            </span>
            <Button type="primary" loading={saveState === "saving"} onClick={onSave}>
              保存
            </Button>
          </div>
        }
      >
        <div style={toWritingTypeCssVars(writingPrefs)}>
          <Input.TextArea
            value={draft}
            maxLength={MAX_PRACTICE_DRAFT_CHARS}
            autoSize={{ minRows: DRAFT_MIN_ROWS }}
            placeholder="在这里写下你的练习稿…"
            style={DRAFT_TEXTAREA_STYLE}
            onChange={(event) => onDraftChange(event.target.value)}
          />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">最多 {MAX_PRACTICE_DRAFT_CHARS} 字</p>
        {saveError !== null && (
          <ErrorBanner className="mt-2" message={saveError} onRetry={onSave} />
        )}
      </SectionCard>

      <SectionCard
        title="点评卡"
        action={
          <Button
            disabled={!canReview || streaming}
            title={canReview ? undefined : "先写下我的稿并保存，再让 AI 点评"}
            onClick={onRequestReview}
          >
            让 AI 点评
          </Button>
        }
      >
        <FeedbackCardView feedback={detail.feedback} traitLabel="风格特征" basisLabel="风格说明" />
      </SectionCard>
    </div>
  );
}

export function FreePieceMissing() {
  return (
    <section>
      <EmptyState padding="lg" action={<Button onClick={() => navigate("/free")}>返回列表</Button>}>
        该练习篇不存在或已被删除
      </EmptyState>
    </section>
  );
}

export function FreeLoadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section>
      <EmptyState padding="lg" action={<Button onClick={onRetry}>重试</Button>}>
        练习篇加载失败
        <span className="mt-1 block text-xs text-muted-foreground/70">{message}</span>
      </EmptyState>
    </section>
  );
}

export interface FreeHeaderProps {
  detail: PracticePieceDetail | null;
  action?: ReactNode;
}

export function FreeHeader({ detail, action }: FreeHeaderProps) {
  return (
    <PageHeader
      title={detail === null ? "自由练习" : freePracticeTopicTitle(detail.topic)}
      truncateTitle
      action={action}
    />
  );
}

export default function FreeDetail({ pieceId }: { pieceId: string }) {
  const { prefs: writingPrefs } = useWritingPrefs();
  const showToast = useUiStore((s) => s.showToast);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  const streaming = useChatStore((s) => s.streaming);

  const [detail, setDetail] = useState<PracticePieceDetail | null>(null);
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function loadDetail(): Promise<void> {
    try {
      const res = await getPracticePiece(pieceId);
      setDetail(res);
      setDraft(res.draft);
      setSavedAt(null);
      setSaveError(null);
    } catch (err) {
      setLoadError({
        code: err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR",
        message: err instanceof ApiError ? err.message : "加载失败，请重试",
      });
    }
  }

  useEffect(() => {
    setDetail(null);
    setLoadError(null);
    void loadDetail();
  }, [pieceId]);

  async function refreshPiece(): Promise<void> {
    try {
      setDetail(await getPracticePiece(pieceId));
    } catch {
      showToast("刷新失败，重新打开这一篇可再看", "error");
    }
  }

  const detailsFrame = useChatStore((s) => s.lastToolDetails);
  const detailsSeq = detailsFrame?.seq ?? null;
  const signalPieceId = freePracticeSignalPieceId(detailsFrame);
  const consumedSeqRef = useRef<number | null>(detailsSeq);
  useEffect(() => {
    if (
      !shouldRefreshFreePiece({
        seq: detailsSeq,
        seqConsumed: consumedSeqRef.current,
        signalPieceId,
        pieceId,
      })
    ) {
      return;
    }
    consumedSeqRef.current = detailsSeq;
    void refreshPiece();
  }, [detailsSeq, signalPieceId, pieceId]);

  async function saveDraft(): Promise<boolean> {
    setSaving(true);
    try {
      const ok = await saveFreeDraft({
        pieceId,
        draft,
        onSaved: (updatedAt) => {
          setDetail((prev) => (prev === null ? prev : { ...prev, draft, updatedAt }));
          setSavedAt(new Date());
          setSaveError(null);
        },
        onFailed: (failure) => {
          if (failure.code === "PRACTICE_NOT_FOUND") {
            setDetail(null);
            setLoadError(failure);
            return;
          }
          setSaveError(failure.message);
        },
      });
      if (ok) showToast("已保存", "success", "save");
      return ok;
    } finally {
      setSaving(false);
    }
  }

  useSaveShortcut(() => saveDraft(), detail !== null);

  function request(message: string): void {
    sendMessage(message, { practice_free_piece_id: pieceId });
    requestFocusInput();
  }

  async function removePiece(): Promise<void> {
    await deletePracticePiece(pieceId);
    showToast("已删除");
    navigate("/free");
  }

  const saveState: SaveState = saving
    ? "saving"
    : detail !== null && draft !== detail.draft
      ? "pending"
      : savedAt !== null
        ? "saved"
        : "idle";

  const unsaved = saveState === "pending" || saveState === "saving";
  async function confirmDiscardDraft(): Promise<boolean> {
    if (!unsaved) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "这篇自由练习尚未保存，离开后将丢失",
    });
  }
  useUnsavedGuard(unsaved, confirmDiscardDraft);

  const missing = loadError?.code === "PRACTICE_NOT_FOUND";
  if (missing) return <FreePieceMissing />;
  if (loadError !== null && detail === null) {
    return <FreeLoadFailure message={loadError.message} onRetry={() => void loadDetail()} />;
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <FreeHeader
        detail={detail}
        action={
          detail === null ? undefined : (
            <Button
              color="danger"
              variant="text"
              size="small"
              title="删除这篇自由练习"
              aria-label="删除这篇自由练习"
              icon={<DeleteOutlined />}
              onClick={() => setDeleteOpen(true)}
            />
          )
        }
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {detail === null ? (
          <Skeleton active title={false} paragraph={{ rows: 4 }} />
        ) : (
          <FreePieceSections
            detail={detail}
            draft={draft}
            onDraftChange={setDraft}
            writingPrefs={writingPrefs}
            saveState={saveState}
            savedAt={savedAt}
            saveError={saveError}
            onSave={() => void saveDraft()}
            canReview={canRequestPracticeReview(detail, draft)}
            streaming={streaming}
            onRequestReview={() => request(FREE_REVIEW_MESSAGE)}
            onRequestTopic={() => request(FREE_TOPIC_MESSAGE)}
          />
        )}
      </div>
      {deleteOpen && (
        <ConfirmDialog
          title="删除这篇自由练习？"
          description="题目、我的稿与点评卡会一并删除，不可恢复。"
          confirmLabel="删除"
          danger
          onConfirm={removePiece}
          onClose={() => setDeleteOpen(false)}
        />
      )}
    </section>
  );
}
