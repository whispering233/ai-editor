import type { ReactNode } from "react";
import { type PracticePieceDetail } from "@whispering233/ai-editor-shared";
import { Button } from "antd";
import { deletePracticePiece, getPracticePiece } from "../lib/api";
import {
  FREE_REVIEW_MESSAGE,
  FREE_TOPIC_MESSAGE,
  freePracticeSignalPieceId,
  freePracticeTopicText,
  freePracticeTopicTitle,
  saveFreeDraft,
  shouldRefreshFreePiece,
} from "../lib/free-practice";
import { canRequestPracticeReview } from "../lib/practice";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import type { SaveState } from "@/components/ui/save-status";
import type { WritingPrefs } from "../hooks/use-writing-prefs";
import {
  PracticeDetailBody,
  PracticeDetailLoadFailure,
  PracticeDetailMissing,
  PracticeDetailShell,
} from "./practice-detail-shared";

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
    <PracticeDetailBody
      intro={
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
      }
      draft={{
        draft,
        onDraftChange,
        writingPrefs,
        saveState,
        savedAt,
        saveError,
        onSave,
        placeholder: "在这里写下你的练习稿…",
      }}
      review={{
        feedback: detail.feedback,
        canReview,
        reviewing: streaming,
        onRequestReview,
        traitLabel: "风格特征",
        basisLabel: "风格说明",
      }}
    />
  );
}

export function FreePieceMissing() {
  return <PracticeDetailMissing message="该练习篇不存在或已被删除" returnPath="/free" />;
}

export function FreeLoadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <PracticeDetailLoadFailure title="练习篇加载失败" message={message} onRetry={onRetry} />;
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
  return (
    <PracticeDetailShell<PracticePieceDetail>
      config={{
        entityId: pieceId,
        fetchDetail: getPracticePiece,
        saveDraft: ({ id, draft, onSaved, onFailed }) =>
          saveFreeDraft({ pieceId: id, draft, onSaved, onFailed }),
        chatContext: { practice_free_piece_id: pieceId },
        refreshSignalId: freePracticeSignalPieceId,
        shouldRefresh: ({ seq, seqConsumed, signalId, entityId }) =>
          shouldRefreshFreePiece({ seq, seqConsumed, signalPieceId: signalId, pieceId: entityId }),
        refreshFailedMessage: "刷新失败，重新打开这一篇可再看",
        discardDescription: "这篇自由练习尚未保存，离开后将丢失",
        deleteActionTitle: "删除这篇自由练习",
        deleteConfirmTitle: "删除这篇自由练习？",
        deleteConfirmDescription: "题目、我的稿与点评卡会一并删除，不可恢复。",
        deleteRequest: deletePracticePiece,
        listPath: "/free",
      }}
      renderHeader={({ detail, action }) => <FreeHeader detail={detail} action={action} />}
      renderSections={({ detail, draft, request, ...s }) => (
        <FreePieceSections
          detail={detail}
          draft={draft}
          onDraftChange={s.onDraftChange}
          writingPrefs={s.writingPrefs}
          saveState={s.saveState}
          savedAt={s.savedAt}
          saveError={s.saveError}
          onSave={s.onSave}
          canReview={canRequestPracticeReview(detail, draft)}
          streaming={s.streaming}
          onRequestReview={() => request(FREE_REVIEW_MESSAGE)}
          onRequestTopic={() => request(FREE_TOPIC_MESSAGE)}
        />
      )}
      renderMissing={() => <FreePieceMissing />}
      renderLoadFailure={({ message, onRetry }) => (
        <FreeLoadFailure message={message} onRetry={onRetry} />
      )}
    />
  );
}
