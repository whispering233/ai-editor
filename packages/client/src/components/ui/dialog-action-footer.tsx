import type { ReactNode } from "react";
import { Button } from "antd";
import { DialogFooter } from "./dialog";

export function DialogActionFooter({
  submitting,
  onCancel,
  confirmLabel,
  onConfirm,
  cancelLabel = "取消",
  cancelDisabled = true,
  submit = false,
  form,
  confirmState = "loading",
  danger = false,
}: {
  submitting: boolean;
  onCancel: () => void;
  confirmLabel: ReactNode;
  onConfirm?: () => void;
  cancelLabel?: string;
  cancelDisabled?: boolean;
  submit?: boolean;
  form?: string;
  confirmState?: "loading" | "disabled" | "both";
  danger?: boolean;
}) {
  return (
    <DialogFooter>
      <Button onClick={onCancel} disabled={cancelDisabled ? submitting : undefined}>
        {cancelLabel}
      </Button>
      <Button
        type="primary"
        danger={danger}
        htmlType={submit ? "submit" : "button"}
        form={form}
        loading={confirmState === "disabled" ? undefined : submitting}
        disabled={confirmState === "loading" ? undefined : submitting}
        onClick={onConfirm}
      >
        {confirmLabel}
      </Button>
    </DialogFooter>
  );
}
