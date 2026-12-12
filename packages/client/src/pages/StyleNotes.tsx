import { useEffect, useRef, useState } from "react";
import {
  MAX_PRACTICE_STYLE_PACK_CHARS,
  resolveAuthor,
  type AuthorEntry,
  type PracticeStylePack,
} from "@whispering233/ai-editor-shared";
import Markdown from "@ant-design/x-markdown";
import { Button, Input, Skeleton } from "antd";
import { EditOutlined, ImportOutlined } from "@ant-design/icons";
import { ErrorBanner } from "@/components/ui/error-banner";
import {
  ApiError,
  getPracticeStylePack,
  resetPracticeStylePack,
  updatePracticeStylePack,
} from "../lib/api";
import { readTextFile } from "../lib/document-io";
import { useSaveShortcut } from "../lib/save-shortcut";
import { AUTHOR_MISSING_HINT } from "../lib/workspace";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";
import { SaveError } from "@/components/ui/save-error";

const EDIT_MIN_ROWS = 16;

export interface StyleNotesBodyProps {
  author: AuthorEntry | null;
  pack: PracticeStylePack | null;
  loadError: string | null;
  onRetry: () => void;
  editing: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  saving: boolean;
  saveError: string | null;
  onSave: () => void;
  onImportClick: () => void;
  onResetClick: () => void;
}

export function StyleNotesBody({
  author,
  pack,
  loadError,
  onRetry,
  editing,
  draft,
  onDraftChange,
  onStartEdit,
  onCancelEdit,
  saving,
  saveError,
  onSave,
  onImportClick,
  onResetClick,
}: StyleNotesBodyProps) {
  const customized = pack?.customized === true;
  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="作家风格说明"
        controls={
          author !== null && !editing ? (
            <span className="ml-auto flex items-center gap-2">
              <Button size="small" icon={<EditOutlined />} onClick={onStartEdit}>
                编辑
              </Button>
              <Button size="small" icon={<ImportOutlined />} onClick={onImportClick}>
                导入 .md
              </Button>
              {customized && (
                <Button size="small" onClick={onResetClick}>
                  恢复预置
                </Button>
              )}
            </span>
          ) : undefined
        }
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {author === null ? (
          <EmptyState padding="sm">{AUTHOR_MISSING_HINT}</EmptyState>
        ) : editing ? (
          <SectionCard title="编辑风格说明">
            <Input.TextArea
              value={draft}
              rows={EDIT_MIN_ROWS}
              maxLength={MAX_PRACTICE_STYLE_PACK_CHARS}
              disabled={saving}
              onChange={(e) => onDraftChange(e.target.value)}
            />
            {saveError !== null ? (
              <SaveError className="mt-2">{saveError}</SaveError>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                最多 {MAX_PRACTICE_STYLE_PACK_CHARS} 字
              </p>
            )}
            <div className="mt-3 flex items-center gap-2">
              <Button type="primary" loading={saving} onClick={onSave}>
                保存
              </Button>
              <Button disabled={saving} onClick={onCancelEdit}>
                取消
              </Button>
            </div>
          </SectionCard>
        ) : pack === null ? (
          loadError !== null ? (
            <ErrorBanner message={loadError} onRetry={onRetry} />
          ) : (
            <Skeleton active title={false} paragraph={{ rows: 4 }} />
          )
        ) : (
          <div className="flex flex-col gap-2">
            {customized && <p className="text-xs text-muted-foreground">当前为自定义版本</p>}
            <SectionCard>
              <Markdown>{pack.content}</Markdown>
            </SectionCard>
          </div>
        )}
      </div>
    </section>
  );
}

type PendingAction = "import" | "reset";

export default function StyleNotes() {
  const authorId = useProjectStore((s) => s.config?.authorId ?? null);
  const author = resolveAuthor(authorId);
  const showToast = useUiStore((s) => s.showToast);

  const [pack, setPack] = useState<PracticeStylePack | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [importText, setImportText] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (author === null) {
      setPack(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setPack(null);
    setLoadError(null);
    getPracticeStylePack()
      .then((res) => {
        if (!cancelled) setPack(res);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof ApiError ? err.message : "加载失败，请重试");
      });
    return () => {
      cancelled = true;
    };
  }, [authorId, reloadTick]);

  async function save(): Promise<boolean> {
    if (draft.trim() === "") {
      setSaveError("风格说明不能为空");
      return false;
    }
    setSaving(true);
    setSaveError(null);
    try {
      setPack(await updatePracticeStylePack(draft));
      setEditing(false);
      showToast("风格说明已保存");
      return true;
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "保存失败，请重试");
      return false;
    } finally {
      setSaving(false);
    }
  }

  useSaveShortcut(() => save(), editing);

  function startEdit(): void {
    setDraft(pack?.content ?? "");
    setSaveError(null);
    setActionError(null);
    setEditing(true);
  }

  function cancelEdit(): void {
    setEditing(false);
    setSaveError(null);
  }

  function closePending(): void {
    setPending(null);
    setImportText(null);
    setActionError(null);
  }

  async function handleImportFile(file: File | null): Promise<void> {
    if (file === null) return;
    setActionError(null);
    const text = await readTextFile(file).catch(() => null);
    if (text === null) {
      setActionError("读不出文件内容，请换一个文件");
      return;
    }
    if (text.trim() === "") {
      setActionError("这个文件里没有文本");
      return;
    }
    if (text.length > MAX_PRACTICE_STYLE_PACK_CHARS) {
      setActionError(
        `文件太长（${text.length} 字，最多 ${MAX_PRACTICE_STYLE_PACK_CHARS} 字），请先裁剪再导入`,
      );
      return;
    }
    setImportText(text);
    setPending("import");
  }

  async function confirmPending(): Promise<void> {
    if (pending === null) return;
    setSaving(true);
    setActionError(null);
    try {
      if (pending === "import") {
        if (importText === null) return;
        setPack(await updatePracticeStylePack(importText));
        showToast("已导入风格说明");
      } else {
        setPack(await resetPracticeStylePack());
        showToast("已恢复预置风格说明");
      }
      closePending();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "操作失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <StyleNotesBody
        author={author}
        pack={pack}
        loadError={loadError}
        onRetry={() => setReloadTick((t) => t + 1)}
        editing={editing}
        draft={draft}
        onDraftChange={setDraft}
        onStartEdit={startEdit}
        onCancelEdit={cancelEdit}
        saving={saving}
        saveError={saveError}
        onSave={() => void save()}
        onImportClick={() => {
          setActionError(null);
          fileInputRef.current?.click();
        }}
        onResetClick={() => {
          setActionError(null);
          setPending("reset");
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.txt,text/markdown"
        aria-label="选择风格说明文件"
        className="hidden"
        onChange={(e) => {
          void handleImportFile(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      {actionError !== null && pending === null && (
        <SaveError className="mt-2">{actionError}</SaveError>
      )}
      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) closePending();
        }}
      >
        <DialogContent width="sm">
          <DialogHeader>
            <DialogTitle>{pending === "import" ? "导入风格说明" : "恢复预置风格说明"}</DialogTitle>
            <DialogDescription>
              {pending === "import"
                ? "导入会替换当前生效的风格说明，原有内容不再保留。"
                : "恢复预置会丢弃当前自定义版本，回到产品预置的风格说明。"}
            </DialogDescription>
          </DialogHeader>
          {actionError !== null && <SaveError className="mt-2">{actionError}</SaveError>}
          <DialogFooter>
            <Button onClick={closePending} disabled={saving}>
              取消
            </Button>
            <Button type="primary" danger loading={saving} onClick={() => void confirmPending()}>
              确认
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
