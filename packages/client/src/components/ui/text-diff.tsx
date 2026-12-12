import { useMemo, useState } from "react";
import { Button } from "antd";
import {
  collapseDiff,
  diffStats,
  diffTextRows,
  TEXT_DIFF_MAX_CHARS,
  TEXT_DIFF_MAX_ROWS,
  type DiffItem,
  type DiffRow,
  type DiffSegment,
} from "@/lib/text-diff";
import { cn } from "@/lib/utils";

const SHELL_CLASS = "rounded-md border border-border";

const BODY_CLASS = "max-h-96 overflow-auto py-1 font-mono text-xs leading-5";

const ROW_CLASS: Record<DiffRow["type"], string> = {
  add: "bg-diff-add-bg",
  del: "bg-diff-remove-bg",
  same: "",
};

const PREFIX: Record<DiffRow["type"], string> = { add: "+", del: "-", same: " " };

export interface TextDiffProps {
  oldText: string;
  newText: string;
  ariaLabel: string;
  identicalText?: string;
  copyOld?: () => void;
  copyOldLabel?: string;
  tooLargeHint?: string;
  maxChars?: number;
  maxRows?: number;
  className?: string;
  bodyClassName?: string;
}

function Segmented({ segments }: { segments: readonly DiffSegment[] }) {
  if (segments.length === 0) return null;
  return (
    <>
      {segments.map((segment, index) => (
        <span key={index} className={segment.changed ? "font-semibold underline underline-offset-2" : undefined}>
          {segment.text}
        </span>
      ))}
    </>
  );
}

function Row({ row }: { row: DiffRow }) {
  return (
    <div className={cn("flex gap-2 px-2", ROW_CLASS[row.type])}>
      <span aria-hidden className="w-3 shrink-0 select-none text-muted-foreground">
        {PREFIX[row.type]}
      </span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">
        <Segmented segments={row.segments} />
        {row.segments.length === 0 ? row.text : null}
      </span>
    </div>
  );
}

function Gap({ count, onExpand }: { count: number; onExpand: () => void }) {
  return (
    <div className="flex gap-2 px-2">
      <span aria-hidden className="w-3 shrink-0 select-none" />
      <button
        type="button"
        className="text-xs text-muted-foreground hover:underline"
        aria-expanded={false}
        onClick={onExpand}
      >
        … 未变 {count} 行 …
      </button>
    </div>
  );
}

export function TextDiff({
  oldText,
  newText,
  ariaLabel,
  identicalText = "两段文本完全一致",
  copyOld,
  copyOldLabel = "复制旧版本",
  tooLargeHint,
  maxChars = TEXT_DIFF_MAX_CHARS,
  maxRows = TEXT_DIFF_MAX_ROWS,
  className,
  bodyClassName,
}: TextDiffProps) {
  const [expanded, setExpanded] = useState(false);
  const oversized = oldText.length > maxChars || newText.length > maxChars;
  const rows = useMemo(
    () => (oversized ? [] : diffTextRows(oldText, newText)),
    [newText, oldText, oversized],
  );
  const tooManyRows = rows.length > maxRows;
  const stats = useMemo(() => diffStats(rows), [rows]);
  const items = useMemo<DiffItem[]>(
    () =>
      oversized || tooManyRows
        ? []
        : expanded
          ? rows.map((row) => ({ type: "row" as const, row }))
          : collapseDiff(rows),
    [expanded, oversized, rows, tooManyRows],
  );
  const hasGap = items.some((item) => item.type === "gap");
  const identical = !oversized && !tooManyRows && stats.added === 0 && stats.removed === 0;

  return (
    <div className={cn(SHELL_CLASS, className)}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-2 py-1">
        {!oversized && !tooManyRows && (
          <span className="text-xs text-muted-foreground tabular-nums">
            +{stats.added} · -{stats.removed}
          </span>
        )}
        {identical && <span className="text-xs text-muted-foreground">{identicalText}</span>}
        <div className="ml-auto flex items-center gap-2">
          {hasGap && (
            <Button size="small" type="text" onClick={() => setExpanded(true)}>
              展开未变段
            </Button>
          )}
          {expanded && stats.same > 0 && (
            <Button size="small" type="text" onClick={() => setExpanded(false)}>
              折叠未变段
            </Button>
          )}
          {copyOld !== undefined && (
            <Button size="small" type="text" onClick={copyOld}>
              {copyOldLabel}
            </Button>
          )}
        </div>
      </div>
      {oversized ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          内容过大，未生成逐行对比（旧版 {oldText.length} 字 / 当前 {newText.length} 字）。
          {tooLargeHint !== undefined ? ` ${tooLargeHint}` : ""}
        </p>
      ) : tooManyRows ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          差异行过多（{rows.length} 行，上限 {maxRows} 行），未生成逐行对比。
        </p>
      ) : (
        <div role="group" aria-label={ariaLabel} className={cn(BODY_CLASS, bodyClassName)}>
          {items.map((item, index) =>
            item.type === "gap" ? (
              <Gap key={`gap-${index}`} count={item.count} onExpand={() => setExpanded(true)} />
            ) : (
              <Row key={`row-${index}`} row={item.row} />
            ),
          )}
        </div>
      )}
    </div>
  );
}