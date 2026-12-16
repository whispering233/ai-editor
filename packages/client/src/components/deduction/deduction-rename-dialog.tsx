import { useState, type FormEvent } from "react";
import { Input } from "antd";
import { MAX_DEDUCTION_NAME_CHARS } from "@whispering233/ai-editor-shared";
import { useDialogSubmit } from "@/hooks/use-dialog-submit";
import { canCloseConfirm } from "@/lib/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DialogActionFooter } from "@/components/ui/dialog-action-footer";
import { FieldError } from "@/components/ui/field-error";
import { SaveError } from "@/components/ui/save-error";

export function DeductionRenameDialog({
  title,
  initialName,
  submitLabel = "保存",
  description,
  emptyMessage = "名称不能为空",
  fallbackError = "重命名失败，请重试",
  formId = "deduction-rename-form",
  onOpenChange,
  onSubmit,
}: {
  title: string;
  initialName: string;
  submitLabel?: string;
  description?: string;
  emptyMessage?: string;
  fallbackError?: string;
  formId?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const { error: submitError, submitting, run } = useDialogSubmit(fallbackError);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      setFieldError(emptyMessage);
      return;
    }
    await run(async () => {
      await onSubmit(trimmed);
      onOpenChange(false);
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (canCloseConfirm(submitting, next)) onOpenChange(false);
      }}
    >
      <DialogContent width="md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-4">
          {description !== undefined && <p className="text-xs text-muted-foreground">{description}</p>}
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-foreground">名称</p>
            <Input
              autoFocus
              value={name}
              maxLength={MAX_DEDUCTION_NAME_CHARS}
              disabled={submitting}
              onChange={(e) => {
                setName(e.target.value);
                setFieldError(null);
              }}
            />
            {fieldError !== null && <FieldError>{fieldError}</FieldError>}
          </div>
          {submitError !== null && <SaveError>{submitError}</SaveError>}
          <DialogActionFooter submitting={submitting} onCancel={() => onOpenChange(false)} confirmLabel={submitLabel} submit />
        </form>
      </DialogContent>
    </Dialog>
  );
}