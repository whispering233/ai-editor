import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  type PracticeFeedbackCard,
  MAX_PRACTICE_DRAFT_CHARS,
} from "@whispering233/ai-editor-shared";
import { Button, Input, Skeleton, Typography } from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import { ApiError } from "../lib/api";
import type { FocusContext } from "../lib/focus";
import { formatTextLength } from "../lib/manuscript";
import { type PracticeFeedbackDimension, practiceFeedbackView } from "../lib/practice";
import { useSaveShortcut } from "../lib/save-shortcut";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import {
  useWritingPrefs,
  toWritingTypeCssVars,
  type WritingPrefs,
} from "../hooks/use-writing-prefs";
import { ErrorBanner } from "@/components/ui/error-banner";
import { SaveStatus, type SaveState } from "@/components/ui/save-status";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "../components/outline/dialogs";
import { navigate } from "../hooks/use-route";
import { useChatStore } from "../stores/chat";
import { useUiStore } from "../stores/ui";

const DRAFT_MIN_ROWS = 12;

const DRAFT_TEXTAREA_STYLE = {
  fontFamily: "var(--writing-font)",
  fontSize: "var(--writing-font-size)",
  lineHeight: "var(--writing-line-height)",
} as const;

function FeedbackRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-2 text-sm">
      <span className="w-16 shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap text-foreground">{children}</span>
    </div>
  );
}

function orDash(text: string): ReactNode {
  return text === "" ? <span className="text-muted-foreground">—</span> : text;
}

function quotesNode(dimension: PracticeFeedbackDimension, basisLabel: string): ReactNode {
  const groups = [
    { label: basisLabel, quotes: dimension.sample_quotes },
    { label: "我的稿", quotes: dimension.draft_quotes },
  ].filter((group) => group.quotes.length > 0);
  if (groups.length === 0) return null;
  return (
    <span className="text-foreground/80">
      {groups.map((group) => (
        <span key={group.label} className="mr-2">
          {group.label}
          {group.quotes.map((quote) => `「${quote}」`).join("")}
        </span>
      ))}
    </span>
  );
}

export interface FeedbackCardViewProps {
  feedback: PracticeFeedbackCard | null;
  traitLabel?: string;
  basisLabel?: string;
}

export function FeedbackCardView({
  feedback,
  traitLabel = "范文特征",
  basisLabel = "范文",
}: FeedbackCardViewProps) {
  const card = practiceFeedbackView(feedback);
  if (card === null) return <Typography.Text type="secondary">还没点评</Typography.Text>;
  return (
    <div className="flex flex-col gap-4">
      {card.summary !== null && <Typography.Text type="secondary">{card.summary}</Typography.Text>}
      {card.dimensions.map((dimension, index) => (
        <div key={index} className="flex flex-col gap-1.5">
          <Typography.Title level={5}>
            {dimension.name === "" ? `维度 ${index + 1}` : dimension.name}
          </Typography.Title>
          <FeedbackRow label={traitLabel}>{orDash(dimension.sample_trait)}</FeedbackRow>
          <FeedbackRow label="你的写法">{orDash(dimension.draft_trait)}</FeedbackRow>
          <FeedbackRow label="引用">{quotesNode(dimension, basisLabel) ?? orDash("")}</FeedbackRow>
          <FeedbackRow label="建议">{orDash(dimension.advice)}</FeedbackRow>
        </div>
      ))}
    </div>
  );
}

export interface PracticeDraftSectionProps {
  draft: string;
  onDraftChange: (value: string) => void;
  writingPrefs: WritingPrefs;
  saveState: SaveState;
  savedAt: Date | null;
  saveError: string | null;
  onSave: () => void;
  placeholder: string;
}

function PracticeDraftSection({
  draft,
  onDraftChange,
  writingPrefs,
  saveState,
  savedAt,
  saveError,
  onSave,
  placeholder,
}: PracticeDraftSectionProps) {
  return (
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
          placeholder={placeholder}
          style={DRAFT_TEXTAREA_STYLE}
          onChange={(event) => onDraftChange(event.target.value)}
        />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">最多 {MAX_PRACTICE_DRAFT_CHARS} 字</p>
      {saveError !== null && <ErrorBanner className="mt-2" message={saveError} onRetry={onSave} />}
    </SectionCard>
  );
}

export interface PracticeReviewSectionProps {
  feedback: PracticeFeedbackCard | null;
  canReview: boolean;
  reviewing: boolean;
  onRequestReview: () => void;
  traitLabel?: string;
  basisLabel?: string;
}

function PracticeReviewSection({
  feedback,
  canReview,
  reviewing,
  onRequestReview,
  traitLabel,
  basisLabel,
}: PracticeReviewSectionProps) {
  return (
    <SectionCard
      title="点评卡"
      action={
        <Button
          disabled={!canReview || reviewing}
          title={canReview ? undefined : "先写下我的稿并保存，再让 AI 点评"}
          onClick={onRequestReview}
        >
          让 AI 点评
        </Button>
      }
    >
      <FeedbackCardView feedback={feedback} traitLabel={traitLabel} basisLabel={basisLabel} />
    </SectionCard>
  );
}

export interface PracticeDetailBodyProps {
  intro: ReactNode;
  draft: PracticeDraftSectionProps;
  review: PracticeReviewSectionProps;
}

export function PracticeDetailBody({ intro, draft, review }: PracticeDetailBodyProps) {
  return (
    <div className="flex flex-col gap-4">
      {intro}
      <PracticeDraftSection {...draft} />
      <PracticeReviewSection {...review} />
    </div>
  );
}

export function PracticeDetailMissing({
  message,
  returnPath,
}: {
  message: string;
  returnPath: string;
}) {
  return (
    <section>
      <EmptyState
        padding="lg"
        action={<Button onClick={() => navigate(returnPath)}>返回列表</Button>}
      >
        {message}
      </EmptyState>
    </section>
  );
}

export function PracticeDetailLoadFailure({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <section>
      <EmptyState padding="lg" action={<Button onClick={onRetry}>重试</Button>}>
        {title}
        <span className="mt-1 block text-xs text-muted-foreground/70">{message}</span>
      </EmptyState>
    </section>
  );
}

interface PracticeDetailData {
  draft: string;
  updatedAt: string;
  feedback: PracticeFeedbackCard | null;
}

interface PracticeDetailConfig<TDetail extends PracticeDetailData> {
  entityId: string;
  fetchDetail: (id: string) => Promise<TDetail>;
  saveDraft: (args: {
    id: string;
    draft: string;
    onSaved: (updatedAt: string) => void;
    onFailed: (failure: { code: string; message: string }) => void;
  }) => Promise<boolean>;
  chatContext: FocusContext;
  refreshSignalId: (frame: { tool: string; args?: unknown } | null) => string | null;
  shouldRefresh: (args: {
    seq: number | null;
    seqConsumed: number | null;
    signalId: string | null;
    entityId: string;
  }) => boolean;
  refreshFailedMessage: string;
  discardDescription: string;
  deleteActionTitle: string;
  deleteConfirmTitle: string;
  deleteConfirmDescription: string;
  deleteRequest: (id: string) => Promise<unknown>;
  listPath: string;
}

interface PracticeDetailSectionsArgs<TDetail extends PracticeDetailData> {
  detail: TDetail;
  draft: string;
  onDraftChange: (value: string) => void;
  writingPrefs: WritingPrefs;
  saveState: SaveState;
  savedAt: Date | null;
  saveError: string | null;
  onSave: () => void;
  streaming: boolean;
  request: (message: string) => void;
}

interface PracticeDetailShellProps<TDetail extends PracticeDetailData> {
  config: PracticeDetailConfig<TDetail>;
  renderHeader: (args: {
    detail: TDetail | null;
    action?: ReactNode;
    unsaved: boolean;
    confirmDiscardDraft: () => Promise<boolean>;
  }) => ReactNode;
  renderSections: (args: PracticeDetailSectionsArgs<TDetail>) => ReactNode;
  renderMissing: () => ReactNode;
  renderLoadFailure: (args: { message: string; onRetry: () => void }) => ReactNode;
}

export function PracticeDetailShell<TDetail extends PracticeDetailData>({
  config,
  renderHeader,
  renderSections,
  renderMissing,
  renderLoadFailure,
}: PracticeDetailShellProps<TDetail>) {
  const { prefs: writingPrefs } = useWritingPrefs();
  const showToast = useUiStore((s) => s.showToast);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  const streaming = useChatStore((s) => s.streaming);
  const [detail, setDetail] = useState<TDetail | null>(null);
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function loadDetail(): Promise<void> {
    try {
      const res = await config.fetchDetail(config.entityId);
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
  }, [config.entityId]);

  async function refreshDetail(): Promise<void> {
    try {
      setDetail(await config.fetchDetail(config.entityId));
    } catch {
      showToast(config.refreshFailedMessage, "error");
    }
  }

  const detailsFrame = useChatStore((s) => s.lastToolDetails);
  const detailsSeq = detailsFrame?.seq ?? null;
  const signalId = config.refreshSignalId(detailsFrame);
  const consumedSeqRef = useRef<number | null>(detailsSeq);
  useEffect(() => {
    if (
      !config.shouldRefresh({
        seq: detailsSeq,
        seqConsumed: consumedSeqRef.current,
        signalId,
        entityId: config.entityId,
      })
    ) {
      return;
    }
    consumedSeqRef.current = detailsSeq;
    void refreshDetail();
  }, [detailsSeq, signalId, config.entityId]);

  async function saveDraft(): Promise<boolean> {
    setSaving(true);
    try {
      const ok = await config.saveDraft({
        id: config.entityId,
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
    sendMessage(message, config.chatContext);
    requestFocusInput();
  }

  async function removeEntity(): Promise<void> {
    await config.deleteRequest(config.entityId);
    showToast("已删除");
    navigate(config.listPath);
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
      description: config.discardDescription,
    });
  }
  useUnsavedGuard(unsaved, confirmDiscardDraft);

  const missing = loadError?.code === "PRACTICE_NOT_FOUND";
  if (missing) return <>{renderMissing()}</>;
  if (loadError !== null && detail === null) {
    return (
      <>{renderLoadFailure({ message: loadError.message, onRetry: () => void loadDetail() })}</>
    );
  }

  const action =
    detail === null ? undefined : (
      <Button
        color="danger"
        variant="text"
        size="small"
        title={config.deleteActionTitle}
        aria-label={config.deleteActionTitle}
        icon={<DeleteOutlined />}
        onClick={() => setDeleteOpen(true)}
      />
    );

  return (
    <section className="flex h-full min-h-0 flex-col">
      {renderHeader({ detail, action, unsaved, confirmDiscardDraft })}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {detail === null ? (
          <Skeleton active title={false} paragraph={{ rows: 4 }} />
        ) : (
          renderSections({
            detail,
            draft,
            onDraftChange: setDraft,
            writingPrefs,
            saveState,
            savedAt,
            saveError,
            onSave: () => void saveDraft(),
            streaming,
            request,
          })
        )}
      </div>
      {deleteOpen && (
        <ConfirmDialog
          title={config.deleteConfirmTitle}
          description={config.deleteConfirmDescription}
          confirmLabel="删除"
          danger
          onConfirm={removeEntity}
          onClose={() => setDeleteOpen(false)}
        />
      )}
    </section>
  );
}
