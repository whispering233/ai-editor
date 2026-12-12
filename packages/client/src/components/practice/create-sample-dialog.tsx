import { useRef, useState, type FormEvent } from "react";
import { Button, Input, Select } from "antd";
import { ImportOutlined } from "@ant-design/icons";
import {
  MAX_PRACTICE_EXCERPT_LABEL_CHARS,
  MAX_PRACTICE_SAMPLE_CHARS,
  PRACTICE_OTHER_WORK_LABEL,
  type AuthorEntry,
} from "@whispering233/ai-editor-shared";
import { ApiError, createPracticeSample } from "../../lib/api";
import { readTextFile } from "../../lib/document-io";
import { useUiStore } from "../../stores/ui";
import { FieldError } from "../ui/field-error";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const OTHER_WORK_SELECT_VALUE = "";

const FIELD_CLASS = "flex flex-col gap-1";
const FIELD_LABEL_CLASS = "text-sm font-medium text-foreground";
const FIELD_HINT_CLASS = "text-xs text-muted-foreground";

export function sampleExcerptLabelFromFileName(fileName: string): string {
  return fileName.replace(/\.[^./\\]+$/, "").slice(0, MAX_PRACTICE_EXCERPT_LABEL_CHARS);
}

export type SampleImportPlan =
  | { action: "apply"; excerptLabel: string; text: string }
  | { action: "error"; message: string };

export function planSampleImport(fileName: string, text: string): SampleImportPlan {
  if (text.trim() === "") return { action: "error", message: "这个文件里没有文本" };
  if (text.length > MAX_PRACTICE_SAMPLE_CHARS) {
    return {
      action: "error",
      message: `文件太长（${text.length} 字，最多 ${MAX_PRACTICE_SAMPLE_CHARS} 字），请先裁剪再导入`,
    };
  }
  return { action: "apply", excerptLabel: sampleExcerptLabelFromFileName(fileName), text };
}

export interface CreateSampleFormBodyProps {
  workOptions: { value: string; label: string }[];
  workId: string;
  onWorkIdChange: (value: string) => void;
  excerptLabel: string;
  onExcerptLabelChange: (value: string) => void;
  text: string;
  onTextChange: (value: string) => void;
  textError: string | null;
  importError: string | null;
  onImportClick: () => void;
  submitting: boolean;
  submitError: string | null;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
}

export function CreateSampleFormBody({
  workOptions,
  workId,
  onWorkIdChange,
  excerptLabel,
  onExcerptLabelChange,
  text,
  onTextChange,
  textError,
  importError,
  onImportClick,
  submitting,
  submitError,
  onSubmit,
  onCancel,
}: CreateSampleFormBodyProps) {
  return (
    <form id="create-practice-sample-form" onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>关联作品</p>
        <Select
          className="w-full"
          value={workId}
          options={workOptions}
          popupMatchSelectWidth={false}
          disabled={submitting}
          onChange={(value: string) => onWorkIdChange(value)}
        />
      </div>

      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>片段说明</p>
        <Input
          autoFocus
          value={excerptLabel}
          maxLength={MAX_PRACTICE_EXCERPT_LABEL_CHARS}
          disabled={submitting}
          placeholder="如：开头一段（可留空）"
          onChange={(e) => onExcerptLabelChange(e.target.value)}
        />
      </div>

      <div className={FIELD_CLASS}>
        <div className="flex items-center gap-2">
          <p className={FIELD_LABEL_CLASS}>范文</p>
          <span className="ml-auto">
            <Button size="small" icon={<ImportOutlined />} disabled={submitting} onClick={onImportClick}>
              导入文本文件
            </Button>
          </span>
        </div>
        <Input.TextArea
          value={text}
          rows={8}
          maxLength={MAX_PRACTICE_SAMPLE_CHARS}
          disabled={submitting}
          placeholder="把范文粘贴到这里（落库后作为快照保留，不再变动）"
          onChange={(e) => onTextChange(e.target.value)}
        />
        {textError !== null ? (
          <FieldError>{textError}</FieldError>
        ) : importError !== null ? (
          <FieldError>{importError}</FieldError>
        ) : (
          <p className={FIELD_HINT_CLASS}>最多 {MAX_PRACTICE_SAMPLE_CHARS} 字</p>
        )}
      </div>

      {submitError !== null && <p className="text-xs text-error-text">{submitError}</p>}

      <DialogFooter>
        <Button onClick={onCancel} disabled={submitting}>
          取消
        </Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          创建
        </Button>
      </DialogFooter>
    </form>
  );
}

export interface CreateSampleDialogProps {
  author: AuthorEntry | null;
  defaultWorkId: string | null;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

export function CreateSampleDialog({
  author,
  defaultWorkId,
  onOpenChange,
  onCreated,
}: CreateSampleDialogProps) {
  const [workId, setWorkId] = useState(defaultWorkId ?? OTHER_WORK_SELECT_VALUE);
  const [excerptLabel, setExcerptLabel] = useState("");
  const [text, setText] = useState("");
  const [textError, setTextError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const workOptions = [
    ...(author?.works ?? []).map((work) => ({ value: work.id, label: work.name })),
    { value: OTHER_WORK_SELECT_VALUE, label: PRACTICE_OTHER_WORK_LABEL },
  ];

  async function importFile(file: File): Promise<void> {
    try {
      const plan = planSampleImport(file.name, await readTextFile(file));
      if (plan.action === "error") {
        setImportError(plan.message);
        return;
      }
      setText(plan.text);
      setExcerptLabel((current) => (current === "" ? plan.excerptLabel : current));
      setImportError(null);
      setTextError(null);
    } catch {
      setImportError("文件读取失败，请重试");
    }
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmedText = text.trim();
    if (trimmedText === "") {
      setTextError("请粘贴或导入范文");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const trimmedLabel = excerptLabel.trim();
      await createPracticeSample({
        work_id: workId === OTHER_WORK_SELECT_VALUE ? null : workId,
        ...(trimmedLabel === "" ? {} : { excerpt_label: trimmedLabel }),
        text: trimmedText,
      });
      useUiStore.getState().showToast("已新建范文");
      onOpenChange(false);
      onCreated();
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent width="lg">
        <DialogHeader>
          <DialogTitle>新建样本</DialogTitle>
        </DialogHeader>
        <CreateSampleFormBody
          workOptions={workOptions}
          workId={workId}
          onWorkIdChange={setWorkId}
          excerptLabel={excerptLabel}
          onExcerptLabelChange={setExcerptLabel}
          text={text}
          onTextChange={(value) => {
            setText(value);
            setTextError(null);
            setImportError(null);
          }}
          textError={textError}
          importError={importError}
          onImportClick={() => fileInputRef.current?.click()}
          submitting={submitting}
          submitError={submitError}
          onSubmit={(e) => void handleSubmit(e)}
          onCancel={() => onOpenChange(false)}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md"
          className="hidden"
          aria-label="选择要导入的范文文件"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file !== undefined) void importFile(file);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}