// 通用 unified diff 渲染（契约 = docs/ui/DESIGN.md `text-diff`）
//
// 唯一实现：调试页提示词对比（`components/debug/prompt-diff.tsx` 薄壳）与章历史抽屉共用。
// 逐行 `+`/`-` 底色、未变段折叠、行内字符级高亮都要行结构，`text-block` 只渲染给定字符串，故不复用。
//
// 三条显示红线：
// 1. 未变段折叠成一行「… 未变 N 行 …」，可展开（默认折叠；一份 1000 字提示词整段铺开只是噪音）；
// 2. 行内高亮 = **加粗 + 下划线**，不另起第三档底色（两档底色已经用掉 success/error，
//    再叠一层同色系只会看不出层次）；
// 3. 行号不做：`+`/`-` 前缀列就是 gutter（diff 的行号有新旧两套编号，一列装不下且没人看）。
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

/** 壳串（与 `text-block` 同档：描边 + 6px 圆角） */
const SHELL_CLASS = "rounded-md border border-border";

/** 滚动区：等宽 12px + 限高（与 `text-block` 同值） */
const BODY_CLASS = "max-h-96 overflow-auto py-1 font-mono text-xs leading-5";

/** 三种行：`+` / `-` / 空格前缀（前缀列固定宽，正文不随行类跳动） */
const ROW_CLASS: Record<DiffRow["type"], string> = {
  add: "bg-diff-add-bg",
  del: "bg-diff-remove-bg",
  same: "",
};

const PREFIX: Record<DiffRow["type"], string> = { add: "+", del: "-", same: " " };

export interface TextDiffProps {
  /** 旧文本（差异左侧 / 被删的那一版） */
  oldText: string;
  /** 新文本（当前版本） */
  newText: string;
  /** 滚动区的无障碍名称（例如「与内置原文的差异」） */
  ariaLabel: string;
  /** 两段完全相同时的文案（缺省「两段文本完全一致」） */
  identicalText?: string;
  /** 复制旧文本（不传则不渲染该按钮） */
  copyOld?: () => void;
  /** 复制按钮文案（缺省「复制旧版本」） */
  copyOldLabel?: string;
  /** 超过 `maxChars` 时的补充提示（例如「可切换「原文」查看」） */
  tooLargeHint?: string;
  /** 长度上限（缺省 = `TEXT_DIFF_MAX_CHARS`；只覆盖，不在此重复定义数值） */
  maxChars?: number;
  /** 差异行上限（缺省 = `TEXT_DIFF_MAX_ROWS`） */
  maxRows?: number;
  className?: string;
  /** 滚动区额外样式（例如历史抽屉的 `max-h-[60vh]`） */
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

/** 未变段折叠行（点击展开全部；展开后这一行就不在了）
 * 自绘 `<button>` 而不走 antd `Button`：这一行嵌在逐行文本流里，高度必须与行一致（20px），
 * antd `Button` 的 24px 会把折叠行顶高一行；且它是「块内展开器」，与上下文卡的组头同一语义。 */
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

/** 通用逐行对比块（纯展示 + 一个「展开未变段」的本地状态） */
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