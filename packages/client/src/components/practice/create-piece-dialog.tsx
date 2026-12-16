import { useState, type FormEvent } from "react";
import { Input } from "antd";
import { MAX_PRACTICE_BRIEF_CHARS, MAX_PRACTICE_TOPIC_CHARS } from "@whispering233/ai-editor-shared";
import { ApiError, createPracticePiece } from "../../lib/api";
import { useUiStore } from "../../stores/ui";
import { PracticeCreateDialog, PracticeFormField, PracticeFormShell } from "./practice-create-shared";

export interface CreatePieceFormBodyProps {
  topic: string; onTopicChange: (value: string) => void;
  brief: string; onBriefChange: (value: string) => void;
  topicError: string | null; submitting: boolean; submitError: string | null;
  onSubmit: (e: FormEvent) => void; onCancel: () => void;
}

export function CreatePieceFormBody({
  topic, onTopicChange, brief, onBriefChange, topicError, submitting, submitError, onSubmit, onCancel,
}: CreatePieceFormBodyProps) {
  return (
    <PracticeFormShell formId="create-practice-piece-form" submitting={submitting} submitError={submitError} onSubmit={onSubmit} onCancel={onCancel}>
      <PracticeFormField label="题目" error={topicError}>
        <Input
          autoFocus value={topic} maxLength={MAX_PRACTICE_TOPIC_CHARS} disabled={submitting}
          placeholder={`如：写一段雨夜的告别（最多 ${MAX_PRACTICE_TOPIC_CHARS} 字）`}
          onChange={(e) => onTopicChange(e.target.value)}
        />
      </PracticeFormField>
      <PracticeFormField label="写作要求" hint={`最多 ${MAX_PRACTICE_BRIEF_CHARS} 字`}>
        <Input.TextArea
          value={brief} rows={4} maxLength={MAX_PRACTICE_BRIEF_CHARS} disabled={submitting}
          placeholder="字数、视角、必须写到的东西……（可留空）"
          onChange={(e) => onBriefChange(e.target.value)}
        />
      </PracticeFormField>
    </PracticeFormShell>
  );
}

export interface CreatePieceDialogProps {
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

export function CreatePieceDialog({ onOpenChange, onCreated }: CreatePieceDialogProps) {
  const [topic, setTopic] = useState("");
  const [brief, setBrief] = useState("");
  const [topicError, setTopicError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmedTopic = topic.trim();
    if (trimmedTopic === "") {
      setTopicError("请填写题目");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const trimmedBrief = brief.trim();
      await createPracticePiece({
        topic_source: "user",
        topic: trimmedTopic,
        ...(trimmedBrief === "" ? {} : { brief: trimmedBrief }),
      });
      useUiStore.getState().showToast("已新建题目");
      onOpenChange(false);
      onCreated();
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PracticeCreateDialog title="新建题目" submitting={submitting} onOpenChange={onOpenChange}>
      <CreatePieceFormBody
        topic={topic}
        onTopicChange={(value) => { setTopic(value); setTopicError(null); }}
        brief={brief}
        onBriefChange={setBrief}
        topicError={topicError}
        submitting={submitting}
        submitError={submitError}
        onSubmit={(e) => void handleSubmit(e)}
        onCancel={() => onOpenChange(false)}
      />
    </PracticeCreateDialog>
  );
}
