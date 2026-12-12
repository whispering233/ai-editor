import { useEffect, useState } from "react";
import { useElapsedSeconds, longTaskElapsedLabel } from "../../hooks/use-elapsed-seconds";
import { Button, Checkbox, Radio, Select } from "antd";
import type { NovelTxtLayout, WorkspaceKind } from "@whispering233/ai-editor-shared";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type ExportBookKind = "project" | "novel" | "txt" | "epub" | "docx";

export const DEFAULT_EXPORT_BOOK_KIND: ExportBookKind = "project";

export const EXPORT_BOOK_OPTIONS: readonly {
  kind: ExportBookKind;
  label: string;
  caption: (name: string) => string;
}[] = [
  {
    kind: "project",
    label: "项目压缩文件",
    caption: (name) => `${name}.zip · 三文件 + 项目规则/提示词（若有）· 可再导入（无损）`,
  },
  {
    kind: "novel",
    label: "小说文档",
    caption: (name) => `${name}-小说文档.zip · 卷/章 markdown 目录树 · 有损`,
  },
  {
    kind: "txt",
    label: "纯文本",
    caption: (name) => `${name}.txt · 整本单文件 · UTF-8 · 有损`,
  },
  {
    kind: "epub",
    label: "电子书（EPUB）",
    caption: (name) => `${name}.epub · EPUB 3 · 卷/章目录 · 有损`,
  },
  {
    kind: "docx",
    label: "Word 文档（.docx）",
    caption: (name) => `${name}.docx · Word · 投稿稿式（A4 / 宋体小四 / 首行缩进）· 有损`,
  },
];

export const WEBNOVEL_LAYOUT_LABEL = "网文排版（段首缩进、段间不空行；文件名加 -网文）";

export function exportBookOptions(workspaceKind: WorkspaceKind) {
  return EXPORT_BOOK_OPTIONS.filter((option) => workspaceKind === "novel" || option.kind === "project");
}

export function exportBookToast(kind: ExportBookKind, name: string): string {
  if (kind === "novel") return `已导出《${name}》小说文档`;
  if (kind === "txt") return `已导出《${name}》纯文本`;
  if (kind === "epub") return `已导出《${name}》电子书`;
  if (kind === "docx") return `已导出《${name}》Word 文档`;
  return `已导出《${name}》备份`;
}

export interface ExportBookFormBodyProps {
  name: string;
  workspaceKind: WorkspaceKind;
  kind: ExportBookKind;
  onKindChange: (kind: ExportBookKind) => void;
  webnovel: boolean;
  onWebnovelChange: (webnovel: boolean) => void;
  rangeChapters?: { id: string; label: string }[];
  rangeFrom?: string | null;
  rangeTo?: string | null;
  onRangeChange?: (from: string | null, to: string | null) => void;
  exporting: boolean;
  elapsedHint?: string | null;
  onExport: () => void;
  onCancel: () => void;
}

export function ExportBookFormBody({
  name,
  workspaceKind,
  kind,
  onKindChange,
  webnovel,
  onWebnovelChange,
  rangeChapters,
  rangeFrom = null,
  rangeTo = null,
  onRangeChange,
  exporting,
  elapsedHint = null,
  onExport,
  onCancel,
}: ExportBookFormBodyProps) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>导出《{name}》</DialogTitle>
      </DialogHeader>
      {kind !== "project" && rangeChapters !== undefined && rangeChapters.length > 0 && onRangeChange !== undefined && (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            章区间（不选 = 全文；编号仍是全书章号）
          </span>
          <div className="flex items-center gap-2">
            <Select
              allowClear
              className="min-w-0 flex-1"
              placeholder="从这一章"
              value={rangeFrom ?? undefined}
              disabled={exporting}
              options={rangeChapters.map((chapter) => ({ value: chapter.id, label: chapter.label }))}
              onChange={(value) => onRangeChange(value ?? null, rangeTo)}
            />
            <span className="shrink-0 text-xs text-muted-foreground">到</span>
            <Select
              allowClear
              className="min-w-0 flex-1"
              placeholder="到这一章"
              value={rangeTo ?? undefined}
              disabled={exporting}
              options={rangeChapters.map((chapter) => ({ value: chapter.id, label: chapter.label }))}
              onChange={(value) => onRangeChange(rangeFrom, value ?? null)}
            />
          </div>
        </div>
      )}
      <Radio.Group
        value={kind}
        onChange={(e) => onKindChange(e.target.value as ExportBookKind)}
        disabled={exporting}
        aria-label="导出类型"
      >
        {exportBookOptions(workspaceKind).map((option) => (
          <div key={option.kind} className="flex flex-col gap-0.5 py-1">
            <Radio value={option.kind}>{option.label}</Radio>
            <span className="pl-6 text-xs text-muted-foreground">{option.caption(name)}</span>
          </div>
        ))}
      </Radio.Group>
      {kind === "txt" && (
        <Checkbox
          checked={webnovel}
          onChange={(e) => onWebnovelChange(e.target.checked)}
          disabled={exporting}
        >
          {WEBNOVEL_LAYOUT_LABEL}
        </Checkbox>
      )}
      <DialogFooter>
        {exporting && (
          <p className="mr-auto text-xs text-muted-foreground tabular-nums">
            正在导出《{name}》…{elapsedHint !== null ? ` ${elapsedHint}` : ""}
          </p>
        )}
        <Button onClick={onCancel} disabled={exporting}>
          取消
        </Button>
        <Button type="primary" loading={exporting} disabled={exporting} onClick={onExport}>
          导出
        </Button>
      </DialogFooter>
    </>
  );
}

export interface ExportBookDialogProps {
  open: boolean;
  name: string;
  workspaceKind: WorkspaceKind;
  exporting: boolean;
  rangeChapters?: { id: string; label: string }[];
  onExport: (kind: ExportBookKind, layout: NovelTxtLayout, range: { fromChapterId?: string; toChapterId?: string }) => void;
  onOpenChange: (open: boolean) => void;
}

export function ExportBookDialog({
  open,
  name,
  workspaceKind,
  rangeChapters,
  exporting,
  onExport,
  onOpenChange,
}: ExportBookDialogProps) {
  const [kind, setKind] = useState<ExportBookKind>(DEFAULT_EXPORT_BOOK_KIND);
  const [webnovel, setWebnovel] = useState(false);
  const [rangeFrom, setRangeFrom] = useState<string | null>(null);
  const [rangeTo, setRangeTo] = useState<string | null>(null);
  const elapsedHint = longTaskElapsedLabel(useElapsedSeconds(exporting));

  useEffect(() => {
    if (!open) return;
    setKind(DEFAULT_EXPORT_BOOK_KIND);
    setWebnovel(false);
    setRangeFrom(null);
    setRangeTo(null);
  }, [open]);

  function close() {
    if (exporting) return;
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent width="md">
        <ExportBookFormBody
          name={name}
          workspaceKind={workspaceKind}
          kind={kind}
          onKindChange={setKind}
          webnovel={webnovel}
          onWebnovelChange={setWebnovel}
          {...(rangeChapters === undefined ? {} : { rangeChapters })}
          rangeFrom={rangeFrom}
          rangeTo={rangeTo}
          onRangeChange={(from, to) => {
            setRangeFrom(from);
            setRangeTo(to);
          }}
          exporting={exporting}
          elapsedHint={elapsedHint}
          onExport={() =>
            onExport(kind, kind === "txt" && webnovel ? "webnovel" : "preserve", {
              ...(rangeFrom === null ? {} : { fromChapterId: rangeFrom }),
              ...(rangeTo === null ? {} : { toChapterId: rangeTo }),
            })
          }
          onCancel={close}
        />
      </DialogContent>
    </Dialog>
  );
}
