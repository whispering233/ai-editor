import { useState } from "react";
import type { FormEvent } from "react";
import { Button, Input } from "antd";
import { MAX_DEDUCTION_NAME_CHARS } from "@whispering233/ai-editor-shared";
import { ApiError } from "@/lib/api";
import { canCloseConfirm } from "@/lib/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field-error";
import { SaveError } from "@/components/ui/save-error";

export function DeductionRenameDialog({
  title,
  initialName,
  submitLabel = "保存",
  onOpenChange,
  onSubmit,
}: {
  title: string;
  initialName: string;
  submitLabel?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      setFieldError("名称不能为空");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "重命名失败，请重试");
    } finally {
      setSubmitting(false);
    }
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
        <form id="deduction-rename-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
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
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)} disabled={submitting}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}