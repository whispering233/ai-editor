import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Drawer, Segmented } from "antd";
import {
  ApiError,
  getChapterSnapshot,
  listChapterSnapshots,
  restoreChapterSnapshot,
  type ChapterSnapshotSummary,
} from "../../lib/api";
import {
  chapterHistoryRows,
  describeCharDelta,
  formatSnapshotAbsolute,
  historyErrorText,
  HISTORY_EMPTY_TEXT,
  HISTORY_RETENTION_TEXT,
  restoreErrorText,
  type ChapterHistoryRow,
} from "../../lib/chapter-history";
import { documentJsonToPlainText } from "../../lib/document-io";
import { useUiStore } from "../../stores/ui";
import { cn } from "../../lib/utils";
import { DocumentEditor } from "../blocknote/document-editor";
import { TextDiff } from "../ui/text-diff";

const DRAWER_WIDTH = 480;

export function ChapterHistoryList({
  rows,
  selectedSeq,
  onSelect,
}: {
  rows: ChapterHistoryRow[];
  selectedSeq: number | null;
  onSelect: (seq: number) => void;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{HISTORY_EMPTY_TEXT}</p>;
  }
  return (
    <ul className="flex flex-col gap-0.5">
      {rows.map((row) => (
        <li key={row.seq}>
          <button
            type="button"
            aria-current={row.seq === selectedSeq ? "true" : undefined}
            onClick={() => onSelect(row.seq)}
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
              row.seq === selectedSeq ? "bg-accent" : "hover:bg-accent",
            )}
          >
            <span className="shrink-0 tabular-nums">{row.relative}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums">
              {row.absolute}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {row.charCountText}
            </span>
            <span className="shrink-0 text-xs tabular-nums">{row.deltaText}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export interface ChapterHistoryDrawerProps {
  chapterId: string;
  currentContent: string;
  flushPending: () => Promise<void>;
  onRestored: (info: { content: string; updatedAt: string; charCount: number }) => void;
  onClose: () => void;
}

export function ChapterHistoryDrawer({
  chapterId,
  currentContent,
  flushPending,
  onRestored,
  onClose,
}: ChapterHistoryDrawerProps) {
  const [snapshots, setSnapshots] = useState<ChapterSnapshotSummary[] | null>(null);
  const [preview, setPreview] = useState<{
    seq: number;
    createdAt: string;
    charCount: number;
    content: string;
  } | null>(null);
  const [previewMode, setPreviewMode] = useState<"diff" | "text">("diff");
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const setChatPanelSuppressed = useUiStore((s) => s.setChatPanelSuppressed);

  const currentText = useMemo(() => documentJsonToPlainText(currentContent), [currentContent]);
  const currentCharCount = currentText.length;

  useEffect(() => {
    setChatPanelSuppressed(true);
    return () => useUiStore.getState().setChatPanelSuppressed(false);
  }, [setChatPanelSuppressed]);

  const reload = useCallback(async (): Promise<void> => {
    try {
      const res = await listChapterSnapshots(chapterId);
      setSnapshots(res.snapshots);
      setError(null);
    } catch (err) {
      setSnapshots([]);
      setError(historyErrorText(err));
    }
  }, [chapterId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function selectSnapshot(seq: number): Promise<void> {
    setPreviewing(true);
    setError(null);
    try {
      const detail = await getChapterSnapshot(chapterId, seq);
      setPreview(detail);
      setPreviewMode("diff");
    } catch (err) {
      setError(historyErrorText(err));
      await reload();
    } finally {
      setPreviewing(false);
    }
  }

  async function restore(): Promise<void> {
    if (preview === null) return;
    const ok = await useUiStore.getState().confirm({
      title: "恢复到此版本",
      description: `将用 ${formatSnapshotAbsolute(
        preview.createdAt,
      )} 的版本覆盖当前正文。恢复前会自动留存当前正文，之后仍可退回。`,
    });
    if (!ok) return;
    setRestoring(true);
    setError(null);
    try {
      await flushPending();
      const res = await restoreChapterSnapshot(chapterId, preview.seq);
      onRestored({ content: preview.content, ...res });
      useUiStore.getState().showToast("已恢复到该版本");
      setPreview(null);
      setPreviewMode("diff");
      await reload();
    } catch (err) {
      setError(restoreErrorText(err));
      if (err instanceof ApiError && err.code === "SNAPSHOT_NOT_FOUND") {
        setPreview(null);
        await reload();
      }
    } finally {
      setRestoring(false);
    }
  }

  const rows =
    snapshots === null ? [] : chapterHistoryRows(snapshots, currentCharCount, Date.now());
  const previewText = useMemo(
    () => (preview === null ? "" : documentJsonToPlainText(preview.content)),
    [preview],
  );

  return (
    <Drawer
      open
      placement="right"
      size={DRAWER_WIDTH}
      zIndex={40}
      mask={false}
      title="历史版本"
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">恢复前会自动留存当前正文</span>
          <Button
            type="primary"
            disabled={preview === null}
            loading={restoring}
            onClick={() => void restore()}
          >
            恢复到此版本
          </Button>
        </div>
      }
    >
      {error !== null && (
        <p className="mb-3 rounded-md border border-border px-3 py-2 text-xs text-error-text">
          {error}
        </p>
      )}
      {preview === null ? (
        <>
          <p className="mb-1 text-xs text-muted-foreground">{HISTORY_RETENTION_TEXT}</p>
          <p className="mb-2 text-xs text-muted-foreground">
            点一条查看该版本内容；保存时服务端自动留存被覆盖的正文。
          </p>
          {snapshots === null ? (
            <p className="text-sm text-muted-foreground">加载中…</p>
          ) : (
            <ChapterHistoryList
              rows={rows}
              selectedSeq={null}
              onSelect={(seq) => void selectSnapshot(seq)}
            />
          )}
        </>
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Button
              color="default"
              variant="text"
              size="small"
              disabled={previewing}
              onClick={() => {
                setPreview(null);
                setPreviewMode("diff");
              }}
            >
              返回列表
            </Button>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums">
              {formatSnapshotAbsolute(preview.createdAt)} ·{" "}
              {describeCharDelta(preview.charCount, currentCharCount)}
            </span>
            <Segmented
              size="small"
              value={previewMode}
              options={[
                { label: "对比", value: "diff" },
                { label: "原文", value: "text" },
              ]}
              onChange={(value) => setPreviewMode(value as "diff" | "text")}
            />
          </div>
          {previewMode === "diff" ? (
            <TextDiff
              oldText={previewText}
              newText={currentText}
              ariaLabel="与当前正文的差异"
              identicalText="与当前正文完全一致"
              tooLargeHint="可切换「原文」查看。"
              bodyClassName="max-h-[60vh]"
            />
          ) : (
            <div className="flex h-[60vh] min-h-0 flex-col overflow-y-auto rounded-md border border-border p-3">
              <DocumentEditor key={preview.seq} initialContent={preview.content} readOnly />
            </div>
          )}
        </>
      )}
    </Drawer>
  );
}