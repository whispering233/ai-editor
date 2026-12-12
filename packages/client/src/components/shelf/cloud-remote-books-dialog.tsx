import { useEffect, useRef, useState } from "react";
import { Button } from "antd";
import type { CloudRemoteBook } from "@whispering233/ai-editor-shared";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { TypeChip } from "@/components/ui/tag-chip";
import { ApiError, getCloudRemoteBooks, importCloudBook } from "@/lib/api";
import {
  CLOUD_REMOTE_ROW_LABELS,
  cloudRemoteBookRowState,
  cloudRemoteBookTitle,
  describeCloudBookMeta,
  describeCloudImportError,
} from "@/lib/cloud-books";
import { navigate } from "@/hooks/use-route";
import { useCloudStore } from "@/stores/cloud";
import { useUiStore } from "@/stores/ui";

export interface CloudRemoteBooksViewProps {
  books: CloudRemoteBook[] | null;
  loadError: string | null;
  loadNotConfigured: boolean;
  importError: string | null;
  importingDir: string | null;
  onImport: (book: CloudRemoteBook) => void;
  onRetry: () => void;
  onOpenCloudSettings: () => void;
  onClose: () => void;
}

export function CloudRemoteBooksView({
  books,
  loadError,
  loadNotConfigured,
  importError,
  importingDir,
  onImport,
  onRetry,
  onOpenCloudSettings,
  onClose,
}: CloudRemoteBooksViewProps) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>从云端恢复</DialogTitle>
        <DialogDescription>
          云端存着这些书的备份——导入会为本机建一本新书（沿用原项目
          id，之后可继续同步），不会自动打开
        </DialogDescription>
      </DialogHeader>

      {loadError !== null ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm break-all text-error-text">{loadError}</p>
          <div className="flex gap-2">
            <Button size="small" onClick={onRetry}>
              重试
            </Button>
            {loadNotConfigured && (
              <Button size="small" onClick={onOpenCloudSettings}>
                去设置页
              </Button>
            )}
          </div>
        </div>
      ) : books === null ? (
        <p className="text-sm text-muted-foreground">正在读取云端备份…</p>
      ) : books.length === 0 ? (
        <EmptyState padding="sm">云端还没有可恢复的备份</EmptyState>
      ) : (
        <ul className="max-h-80 divide-y divide-hairline-soft overflow-y-auto rounded-lg border border-border">
          {books.map((book) => {
            const state = cloudRemoteBookRowState(book);
            const meta = describeCloudBookMeta(book);
            return (
              <li
                key={book.dirName}
                className="flex items-center gap-3 px-3 py-2 transition-colors hover:bg-muted"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">{cloudRemoteBookTitle(book)}</p>
                  {meta !== null && (
                    <p className="truncate text-xs text-muted-foreground">{meta}</p>
                  )}
                </div>
                {state === "importable" ? (
                  <Button
                    size="small"
                    className="shrink-0"
                    loading={importingDir === book.dirName}
                    disabled={importingDir !== null}
                    onClick={() => onImport(book)}
                  >
                    导入
                  </Button>
                ) : (
                  <TypeChip className="shrink-0">{CLOUD_REMOTE_ROW_LABELS[state]}</TypeChip>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {importError !== null && <p className="text-sm break-all text-error-text">{importError}</p>}

      <DialogFooter>
        <Button onClick={onClose} disabled={importingDir !== null}>
          关闭
        </Button>
      </DialogFooter>
    </>
  );
}

export interface CloudRemoteBooksDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}

export function CloudRemoteBooksDialog({
  open,
  onOpenChange,
  onImported,
}: CloudRemoteBooksDialogProps) {
  const [books, setBooks] = useState<CloudRemoteBook[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNotConfigured, setLoadNotConfigured] = useState(false);
  const [importingDir, setImportingDir] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const seq = useRef(0);

  async function load() {
    const mine = ++seq.current;
    setBooks(null);
    setLoadError(null);
    setLoadNotConfigured(false);
    setImportingDir(null);
    setImportError(null);
    try {
      const res = await getCloudRemoteBooks();
      if (mine !== seq.current) return;
      setBooks(res.books);
    } catch (err) {
      if (mine !== seq.current) return;
      const code = err instanceof ApiError ? err.code : null;
      setLoadNotConfigured(code === "CLOUD_NOT_CONFIGURED");
      setLoadError(describeCloudImportError(code, err instanceof ApiError ? err.message : ""));
    }
  }

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open]);

  async function runImport(book: CloudRemoteBook) {
    if (importingDir !== null) return;
    setImportingDir(book.dirName);
    setImportError(null);
    try {
      const res = await importCloudBook({ dirName: book.dirName });
      seq.current += 1;
      onOpenChange(false);
      useUiStore.getState().showToast(`已从云端恢复《${res.name}》`, "success");
      onImported();
    } catch (err) {
      setImportError(
        describeCloudImportError(
          err instanceof ApiError ? err.code : null,
          err instanceof ApiError ? err.message : "",
        ),
      );
    } finally {
      setImportingDir(null);
    }
  }

  function openCloudSettings() {
    useCloudStore.getState().requestCloudPane();
    navigate("/preferences");
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && importingDir !== null) return;
        onOpenChange(next);
      }}
    >
      <DialogContent width="lg">
        <CloudRemoteBooksView
          books={books}
          loadError={loadError}
          loadNotConfigured={loadNotConfigured}
          importError={importError}
          importingDir={importingDir}
          onImport={(book) => void runImport(book)}
          onRetry={() => void load()}
          onOpenCloudSettings={openCloudSettings}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
