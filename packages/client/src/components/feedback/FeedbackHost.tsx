import { useEffect, useRef } from "react";
import { App, Button } from "antd";
import { CloseOutlined, ExclamationCircleFilled } from "@ant-design/icons";
import { useUiStore, TOAST_DURATION_MS, type Toast, type ToastKind } from "../../stores/ui";
import { ConfirmDialog } from "../outline/dialogs";

const TOAST_DURATION_SECONDS = TOAST_DURATION_MS / 1000;

export function toastMessageArgs(toast: Toast): {
  content: string;
  type: ToastKind;
  duration: number;
  key?: string;
} {
  return {
    content: toast.text,
    type: toast.kind,
    duration: TOAST_DURATION_SECONDS,
    ...(toast.key !== undefined ? { key: toast.key } : {}),
  };
}

export function shouldNotifyToast(toast: Toast | null, lastHandledToastId: number | null): boolean {
  return toast !== null && toast.id !== lastHandledToastId;
}

function ConfirmDialogBridge() {
  const confirmState = useUiStore((s) => s.confirmState);
  const resolveConfirm = useUiStore((s) => s.resolveConfirm);
  if (confirmState === null) return null;
  return (
    <ConfirmDialog
      title={confirmState.title}
      description={confirmState.description ?? ""}
      confirmLabel="确认"
      danger={confirmState.danger}
      onConfirm={async () => resolveConfirm(true)}
      onClose={() => resolveConfirm(false)}
    />
  );
}

export function FeedbackHost() {
  const toastState = useUiStore((s) => s.toast);
  const error = useUiStore((s) => s.error);
  const clearError = useUiStore((s) => s.clearError);
  const { message } = App.useApp();
  const lastHandledToastId = useRef<number | null>(null);

  useEffect(() => {
    if (!toastState || !shouldNotifyToast(toastState, lastHandledToastId.current)) return;
    lastHandledToastId.current = toastState.id;
    message.open(toastMessageArgs(toastState));
  }, [toastState, message]);

  return (
    <>
      <ConfirmDialogBridge />
      {error && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 z-50 flex w-[min(92vw,32rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive shadow-lg"
        >
          <ExclamationCircleFilled className="shrink-0 text-base" />
          <p className="min-w-0 flex-1">{error.message}</p>
          <Button
            color="default" variant="text"
            size="small"
            aria-label="关闭错误提示"
            onClick={clearError}
            icon={<CloseOutlined className="text-base" />}
          />
        </div>
      )}
    </>
  );
}
