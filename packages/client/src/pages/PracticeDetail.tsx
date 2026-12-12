import { useEffect, useRef, useState, type ReactNode } from "react";
import type {
  AuthorEntry,
  PracticeFeedbackCard,
  PracticeSampleDetail,
} from "@whispering233/ai-editor-shared";
import { MAX_PRACTICE_DRAFT_CHARS, resolveAuthor } from "@whispering233/ai-editor-shared";
import { Button, Input, Skeleton, Typography } from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import { ApiError, deletePracticeSample, getPracticeSample } from "../lib/api";
import {
  PRACTICE_REVIEW_MESSAGE,
  canRequestPracticeReview,
  practiceFeedbackSignalSampleId,
  practiceFeedbackView,
  practiceWorkLabel,
  savePracticeDraft,
  shouldRefreshPracticeCard,
  type PracticeFeedbackDimension,
} from "../lib/practice";
import { formatTextLength } from "../lib/manuscript";
import { useSaveShortcut } from "../lib/save-shortcut";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import { ErrorBanner } from "@/components/ui/error-banner";
import { PageHeader } from "@/components/ui/page-header";
import { SaveStatus, type SaveState } from "@/components/ui/save-status";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "../components/outline/dialogs";
import { navigate } from "../hooks/use-route";
import { useWritingPrefs, toWritingTypeCssVars, type WritingPrefs } from "../hooks/use-writing-prefs";
import { useChatStore } from "../stores/chat";
import { useProjectStore } from "../stores/project";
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
  if (card === null) {
    return <Typography.Text type="secondary">还没点评</Typography.Text>;
  }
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

export interface PracticeSampleSectionsProps {
  detail: PracticeSampleDetail;
  draft: string;
  onDraftChange: (value: string) => void;
  writingPrefs: WritingPrefs;
  saveState: SaveState;
  savedAt: Date | null;
  saveError: string | null;
  onSave: () => void;
  canReview: boolean;
  reviewing: boolean;
  onRequestReview: () => void;
}

export function PracticeSampleSections({
  detail,
  draft,
  onDraftChange,
  writingPrefs,
  saveState,
  savedAt,
  saveError,
  onSave,
  canReview,
  reviewing,
  onRequestReview,
}: PracticeSampleSectionsProps) {
  return (
    <div className="flex flex-col gap-4">
      <SectionCard title="范文">
        <p className="whitespace-pre-wrap text-sm text-foreground">{detail.text}</p>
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
            placeholder="在这里写下你的仿写…"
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
            disabled={!canReview || reviewing}
            title={canReview ? undefined : "先写下我的稿并保存，再让 AI 点评"}
            onClick={onRequestReview}
          >
            让 AI 点评
          </Button>
        }
      >
        <FeedbackCardView feedback={detail.feedback} />
      </SectionCard>
    </div>
  );
}

export function PracticeSampleMissing() {
  return (
    <section>
      <EmptyState padding="lg" action={<Button onClick={() => navigate("/practice")}>返回列表</Button>}>
        该练习样本不存在或已被删除
      </EmptyState>
    </section>
  );
}

export function PracticeLoadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section>
      <EmptyState padding="lg" action={<Button onClick={onRetry}>重试</Button>}>
        练习样本加载失败
        <span className="mt-1 block text-xs text-muted-foreground/70">{message}</span>
      </EmptyState>
    </section>
  );
}

export interface PracticeHeaderProps {
  detail: PracticeSampleDetail | null;
  author: AuthorEntry | null;
  action?: ReactNode;
}

export function PracticeHeader({ detail, author, action }: PracticeHeaderProps) {
  const workName = detail === null ? "" : practiceWorkLabel(author, detail.workId);
  const excerptLabel = detail?.excerptLabel.trim() ?? "";
  return (
    <PageHeader
      title={detail === null ? "练习" : excerptLabel === "" ? workName : excerptLabel}
      truncateTitle
      action={action}
      description={
        detail !== null && (
          <span className="text-xs text-muted-foreground">
            {workName}
            {author !== null && ` · ${author.name}`}
          </span>
        )
      }
    />
  );
}

export default function PracticeDetail({ sampleId }: { sampleId: string }) {
  const { prefs: writingPrefs } = useWritingPrefs();
  const author = resolveAuthor(useProjectStore((s) => s.config?.authorId ?? null));
  const showToast = useUiStore((s) => s.showToast);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  const streaming = useChatStore((s) => s.streaming);

  const [detail, setDetail] = useState<PracticeSampleDetail | null>(null);
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function loadDetail(): Promise<void> {
    try {
      const res = await getPracticeSample(sampleId);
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
  }, [sampleId]);

  async function refreshCard(): Promise<void> {
    try {
      setDetail(await getPracticeSample(sampleId));
    } catch {
      showToast("点评卡刷新失败，重新打开这份样本可再看", "error");
    }
  }

  const detailsFrame = useChatStore((s) => s.lastToolDetails);
  const detailsSeq = detailsFrame?.seq ?? null;
  const signalSampleId = practiceFeedbackSignalSampleId(detailsFrame);
  const consumedSeqRef = useRef<number | null>(detailsSeq);
  useEffect(() => {
    if (
      !shouldRefreshPracticeCard({
        seq: detailsSeq,
        consumedSeq: consumedSeqRef.current,
        signalSampleId,
        sampleId,
      })
    ) {
      return;
    }
    consumedSeqRef.current = detailsSeq;
    void refreshCard();
  }, [detailsSeq, signalSampleId, sampleId]);

  async function saveDraft(): Promise<boolean> {
    setSaving(true);
    try {
      const ok = await savePracticeDraft({
        sampleId,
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

  function requestReview(): void {
    sendMessage(PRACTICE_REVIEW_MESSAGE, { practice_sample_id: sampleId });
    requestFocusInput();
  }

  async function removeSample(): Promise<void> {
    await deletePracticeSample(sampleId);
    showToast("已删除");
    navigate("/practice");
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
      description: "这篇练习稿尚未保存，离开后将丢失",
    });
  }
  useUnsavedGuard(unsaved, confirmDiscardDraft);

  const missing = loadError?.code === "PRACTICE_NOT_FOUND";
  if (missing) return <PracticeSampleMissing />;
  if (loadError !== null && detail === null) {
    return <PracticeLoadFailure message={loadError.message} onRetry={() => void loadDetail()} />;
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PracticeHeader
        detail={detail}
        author={author}
        action={
          detail === null ? undefined : (
            <Button
              color="danger"
              variant="text"
              size="small"
              title="删除这篇范文样本"
              aria-label="删除这篇范文样本"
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
          <PracticeSampleSections
            detail={detail}
            draft={draft}
            onDraftChange={setDraft}
            writingPrefs={writingPrefs}
            saveState={saveState}
            savedAt={savedAt}
            saveError={saveError}
            onSave={() => void saveDraft()}
            canReview={canRequestPracticeReview(detail, draft)}
            reviewing={streaming}
            onRequestReview={requestReview}
          />
        )}
      </div>
      {deleteOpen && (
        <ConfirmDialog
          title="删除这篇范文样本？"
          description="范文、我的稿与点评卡会一并删除，不可恢复。"
          confirmLabel="删除"
          danger
          onConfirm={removeSample}
          onClose={() => setDeleteOpen(false)}
        />
      )}
    </section>
  );
}
