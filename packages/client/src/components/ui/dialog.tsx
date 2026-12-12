import * as React from "react";
import { Modal } from "antd";
import { CloseOutlined } from "@ant-design/icons";

import { cn } from "@/lib/utils";

export const DIALOG_WIDTHS = {
  sm: 384,
  md: 448,
  lg: 512,
  xl: 576,
  "2xl": 672,
} as const;

type DialogWidth = keyof typeof DIALOG_WIDTHS;

interface DialogContextValue {
  open: boolean;
  close: () => void;
}
const DialogContext = React.createContext<DialogContextValue | null>(null);

function Dialog({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const value = React.useMemo<DialogContextValue>(
    () => ({ open, close: () => onOpenChange(false) }),
    [open, onOpenChange],
  );
  return <DialogContext.Provider value={value}>{children}</DialogContext.Provider>;
}

let lastFocusOutsideDialog: HTMLElement | null = null;
const FOCUS_TRACKER_KEY = "__aiEditorDialogFocusTracker";
const globals = globalThis as typeof globalThis & { [FOCUS_TRACKER_KEY]?: boolean };
if (typeof document !== "undefined" && globals[FOCUS_TRACKER_KEY] !== true) {
  globals[FOCUS_TRACKER_KEY] = true;
  document.addEventListener(
    "focusin",
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest(".ant-modal")) return;
      lastFocusOutsideDialog = target;
    },
    true,
  );
}

function restoreFocusOutsideDialog() {
  const target = lastFocusOutsideDialog;
  if (target !== null && target.isConnected) target.focus({ preventScroll: true });
}

function DialogClose({ children, ...props }: React.ComponentProps<"button">) {
  const ctx = React.useContext(DialogContext);
  return (
    <button type="button" data-slot="dialog-close" onClick={() => ctx?.close()} {...props}>
      {children}
    </button>
  );
}

const CONTAINER_STYLE: React.CSSProperties = {
  padding: 16,
  border: "1px solid var(--ant-color-border-secondary)",
  boxShadow: "var(--float-shadow)",
  maxHeight: "calc(100vh - 4rem)",
  overflowY: "auto",
};
const BODY_STYLE: React.CSSProperties = {
  display: "grid",
  gap: 16,
  padding: 0,
};
const MASK_STYLE: React.CSSProperties = {
  backgroundColor: "var(--modal-mask)",
  backdropFilter: "blur(2px)",
};

function DialogContent({
  children,
  showCloseButton = true,
  width = "md",
}: {
  children?: React.ReactNode;
  showCloseButton?: boolean;
  width?: DialogWidth;
}) {
  const ctx = React.useContext(DialogContext);
  const open = ctx?.open ?? false;
  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (open) wasOpenRef.current = true;
  }, [open]);
  React.useEffect(
    () => () => {
      if (wasOpenRef.current) restoreFocusOutsideDialog();
    },
    [],
  );
  if (ctx === null) return null;
  return (
    <Modal
      open={ctx.open}
      onCancel={ctx.close}
      afterClose={restoreFocusOutsideDialog}
      footer={null}
      closable={false}
      centered
      destroyOnHidden
      keyboard
      mask={{ closable: true }}
            focusable={{ trap: true, focusTriggerAfterClose: false }}
      width={DIALOG_WIDTHS[width]}
      styles={{ container: CONTAINER_STYLE, body: BODY_STYLE, mask: MASK_STYLE }}
    >
      {children}
      {showCloseButton && (
        <DialogClose
          className="absolute top-2 right-2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="关闭"
        >
          <CloseOutlined className="text-base" />
        </DialogClose>
      )}
    </Modal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1.5 pr-6", className)}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
  className?: string;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-4 mt-2 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogClose className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted">
          关闭
        </DialogClose>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <h2
      data-slot="dialog-title"
      className={cn("text-base leading-snug font-medium", className)}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle };
