import type { FormEvent, ReactNode } from "react";
import { FieldError } from "../ui/field-error";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogActionFooter } from "@/components/ui/dialog-action-footer";
import { canCloseConfirm } from "@/lib/confirm-dialog";

export function PracticeFormField({
  label, action, error, hint, children,
}: {
  label: string; action?: ReactNode; error?: string | null; hint?: string; children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      {action === undefined ? (
        <p className="text-sm font-medium text-foreground">{label}</p>
      ) : (
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-foreground">{label}</p>
          <span className="ml-auto">{action}</span>
        </div>
      )}
      {children}
      {error !== undefined && error !== null ? (
        <FieldError>{error}</FieldError>
      ) : hint !== undefined ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function PracticeFormShell({
  formId, submitting, submitError, onSubmit, onCancel, children,
}: {
  formId: string; submitting: boolean; submitError: string | null;
  onSubmit: (e: FormEvent) => void; onCancel: () => void; children: ReactNode;
}) {
  return (
    <form id={formId} onSubmit={onSubmit} className="flex flex-col gap-4">
      {children}
      {submitError !== null && <p className="text-xs text-error-text">{submitError}</p>}
      <DialogActionFooter submitting={submitting} onCancel={onCancel} confirmLabel="创建" submit />
    </form>
  );
}

export function PracticeCreateDialog({
  title, submitting, onOpenChange, children,
}: {
  title: string; submitting: boolean; onOpenChange: (open: boolean) => void; children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(next) => { if (canCloseConfirm(submitting, next)) onOpenChange(false); }}>
      <DialogContent width="lg">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
