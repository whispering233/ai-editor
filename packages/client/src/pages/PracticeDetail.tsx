import type { ReactNode } from "react";
import { type AuthorEntry, type PracticeSampleDetail, resolveAuthor } from "@whispering233/ai-editor-shared";
import { deletePracticeSample, getPracticeSample } from "../lib/api";
import {
  PRACTICE_REVIEW_MESSAGE,
  canRequestPracticeReview,
  practiceFeedbackSignalSampleId,
  practiceWorkLabel,
  savePracticeDraft,
  shouldRefreshPracticeCard,
} from "../lib/practice";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import type { SaveState } from "@/components/ui/save-status";
import type { WritingPrefs } from "../hooks/use-writing-prefs";
import { useProjectStore } from "../stores/project";
import {
  PracticeDetailBody,
  PracticeDetailLoadFailure,
  PracticeDetailMissing,
  PracticeDetailShell,
} from "./practice-detail-shared";

export interface PracticeSampleSectionsProps {
  detail: PracticeSampleDetail; draft: string; onDraftChange: (value: string) => void; writingPrefs: WritingPrefs;
  saveState: SaveState; savedAt: Date | null; saveError: string | null; onSave: () => void;
  canReview: boolean; reviewing: boolean; onRequestReview: () => void;
}

export function PracticeSampleSections({
  detail, draft, onDraftChange, writingPrefs, saveState, savedAt, saveError, onSave,
  canReview, reviewing, onRequestReview,
}: PracticeSampleSectionsProps) {
  return (
    <PracticeDetailBody
      intro={
        <SectionCard title="范文">
          <p className="whitespace-pre-wrap text-sm text-foreground">{detail.text}</p>
        </SectionCard>
      }
      draft={{ draft, onDraftChange, writingPrefs, saveState, savedAt, saveError, onSave, placeholder: "在这里写下你的仿写…" }}
      review={{ feedback: detail.feedback, canReview, reviewing, onRequestReview }}
    />
  );
}

export function PracticeSampleMissing() {
  return <PracticeDetailMissing message="该练习样本不存在或已被删除" returnPath="/practice" />;
}

export function PracticeLoadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <PracticeDetailLoadFailure title="练习样本加载失败" message={message} onRetry={onRetry} />;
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
  const author = resolveAuthor(useProjectStore((s) => s.config?.authorId ?? null));
  return (
    <PracticeDetailShell<PracticeSampleDetail>
      config={{
        entityId: sampleId, fetchDetail: getPracticeSample,
        saveDraft: ({ id, draft, onSaved, onFailed }) => savePracticeDraft({ sampleId: id, draft, onSaved, onFailed }),
        chatContext: { practice_sample_id: sampleId }, refreshSignalId: practiceFeedbackSignalSampleId,
        shouldRefresh: ({ seq, seqConsumed, signalId, entityId }) =>
          shouldRefreshPracticeCard({ seq, consumedSeq: seqConsumed, signalSampleId: signalId, sampleId: entityId }),
        refreshFailedMessage: "点评卡刷新失败，重新打开这份样本可再看", discardDescription: "这篇练习稿尚未保存，离开后将丢失",
        deleteActionTitle: "删除这篇范文样本", deleteConfirmTitle: "删除这篇范文样本？",
        deleteConfirmDescription: "范文、我的稿与点评卡会一并删除，不可恢复。",
        deleteRequest: deletePracticeSample, listPath: "/practice",
      }}
      renderHeader={({ detail, action }) => (
        <PracticeHeader detail={detail} author={author} action={action} />
      )}
      renderSections={({ detail, draft, request, ...s }) => (
        <PracticeSampleSections detail={detail} draft={draft} onDraftChange={s.onDraftChange} writingPrefs={s.writingPrefs} saveState={s.saveState} savedAt={s.savedAt} saveError={s.saveError} onSave={s.onSave} canReview={canRequestPracticeReview(detail, draft)} reviewing={s.streaming} onRequestReview={() => request(PRACTICE_REVIEW_MESSAGE)} />
      )}
      renderMissing={() => <PracticeSampleMissing />}
      renderLoadFailure={({ message, onRetry }) => <PracticeLoadFailure message={message} onRetry={onRetry} />}
    />
  );
}
