// 改名弹窗（推演 / 副大纲共用）：两者都是「一句名字 + 保存」，端点分别是
// `PATCH /deduction/sessions/:id` 与 `PATCH /deduction/drafts/:id`（名称上限同 = shared
// `MAX_DEDUCTION_NAME_CHARS`）。抽一份而不是各写一遍：在途不可关、字段级错误、名称上限三处
// 一旦各写一份就会漂移（同 `lib/confirm-dialog` 收口的理由）。
//
// 提交归调用方（`onSubmit` 抛错 → 框内内联错误且不关框）；本组件只管校验空前缀与在途态。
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
  /** 预填的当前名（换对象时调用方按 id 重挂本组件，不留上一次的草稿） */
  initialName: string;
  submitLabel?: string;
  onOpenChange: (open: boolean) => void;
  /** 提交（抛错 = 失败：留在框内显示服务端文案） */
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
      // 不吞错：400（名称非法）/ 409（在途对话）与网络失败都留在框内可读
      setSubmitError(err instanceof ApiError ? err.message : "重命名失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      // 在途不可关（判定单源 = `lib/confirm-dialog` 的 canCloseConfirm）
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