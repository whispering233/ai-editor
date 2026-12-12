import { useState } from "react";
import { Button, Checkbox } from "antd";
import type { ProjectDeleteRes } from "@whispering233/ai-editor-shared";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, deleteProject } from "@/lib/api";
import { describeDeleteBookError } from "@/lib/error-messages";
import { useUiStore } from "@/stores/ui";
import { SaveError } from "@/components/ui/save-error";

export interface BookDeleteTarget {
  id: string;
  name: string;
  path: string;
}

export const BOOK_DELETE_REMOTE_DEFAULT = false;

export const BOOK_DELETE_CONSEQUENCES = [
  "本地目录连同 .backups/ 里的全部备份一并删除，不可恢复",
  "已启用云备份时，会先把当前状态推送到云端（云端不会停在旧状态）",
] as const;

export function bookDeleteConfirmView(error: string | null): {
  confirmLabel: string;
  force: boolean;
  note: string | null;
} {
  return error === null
    ? { confirmLabel: "删除", force: false, note: null }
    : {
        confirmLabel: "仍要删除",
        force: true,
        note: "仍要删除：最新改动不会上传云端（云端那份保持原样）",
      };
}

export function bookDeleteToast(
  res: ProjectDeleteRes,
  name: string,
): { text: string; kind: "success" | "error" } {
  const parts = [`已删除《${name}》`];
  if (res.pushed !== undefined) parts.push(`（删前已推送一份 ${res.pushed.fileName} 到云端）`);
  if (res.remoteDeleted === true) parts.push("（云端备份也已删除）");
  if (res.remoteError !== undefined) {
    return {
      text: `${parts.join("")}——云端备份未能删除（${res.remoteError.message}），可到云盘网页手动清理`,
      kind: "error",
    };
  }
  return { text: parts.join(""), kind: "success" };
}

export function BookDeleteDialog({
  book,
  onDeleted,
  onOpenChange,
}: {
  book: BookDeleteTarget | null;
  onDeleted: (book: BookDeleteTarget) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const [deleteRemote, setDeleteRemote] = useState<boolean>(BOOK_DELETE_REMOTE_DEFAULT);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = bookDeleteConfirmView(error);

  function resetLocal() {
    setError(null);
    setDeleteRemote(BOOK_DELETE_REMOTE_DEFAULT);
  }

  function close() {
    if (deleting) return;
    resetLocal();
    onOpenChange(false);
  }

  async function runDelete(force: boolean) {
    if (book === null || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await deleteProject({ path: book.path, force, delete_remote: deleteRemote });
      const toast = bookDeleteToast(res, book.name);
      useUiStore.getState().showToast(toast.text, toast.kind);
      resetLocal();
      onOpenChange(false);
      onDeleted(book);
    } catch (err) {
      setError(
        describeDeleteBookError(
          err instanceof ApiError ? err.code : null,
          err instanceof ApiError ? err.message : "",
        ),
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog
      open={book !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent width="md">
        <DialogHeader>
          <DialogTitle>删除《{book?.name}》</DialogTitle>
          <DialogDescription>删除不可恢复。这次删除会做三件事：</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {BOOK_DELETE_CONSEQUENCES.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <Checkbox
          checked={deleteRemote}
          onChange={(e) => setDeleteRemote(e.target.checked)}
          disabled={deleting}
        >
          同时删除云端备份
        </Checkbox>
        {error !== null && <SaveError>{error}</SaveError>}
        {view.note !== null && <SaveError>{view.note}</SaveError>}
        <DialogFooter>
          <Button onClick={close} disabled={deleting}>
            取消
          </Button>
          <Button type="primary" danger loading={deleting} onClick={() => void runDelete(view.force)}>
            {view.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
