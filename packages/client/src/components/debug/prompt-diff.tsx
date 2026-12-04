// 「自定义 vs 内置」的行内对比块（契约 = docs/ui/DESIGN.md `prompt-override`）
//
// 分层：差异数据在 `lib/prompt-diff.ts`（纯函数），本文件只渲染。**它不是 `text-block`**：
// 逐行 `+`/`-` 底色、未变段折叠、行内字符级高亮都要行结构，`text-block` 只渲染给定字符串。
// 视觉几何（描边 / 圆角 / 等宽 / 限高 / 内滚）与 `text-block` 同一套，不另立一套观感。
//
// 三条显示红线：
// 1. 未变段折叠成一行「… 未变 N 行 …」，可展开（默认折叠；一份 1000 字提示词整段铺开只是噪音）；
// 2. 行内高亮 = **加粗 + 下划线**，不另起第三档底色（两档底色已经用掉 success/error，
//    再叠一层同色系只会看不出层次）；
// 3. 行号不做：`+`/`-` 前缀列就是 gutter（diff 的行号有新旧两套编号，一列装不下且没人看）。
import { useMemo, useState } from "react";
import { Button } from "antd";
import { cn } from "@/lib/utils";
import { collapseDiff, diffPromptRows, diffStats, type DiffItem, type DiffRow, type DiffSegment } from "../../lib/prompt-diff";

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

export interface PromptDiffProps {
  /** 内置原文（旧） */
  builtin: string;
  /** 当前文本（新） */
  custom: string;
  /** 复制内置原文（不传则不渲染该按钮） */
  onCopyBuiltin?: () => void;
  className?: string;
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

/** 行内对比块（纯展示 + 一个「展开未变段」的本地状态） */
export function PromptDiff({ builtin, custom, onCopyBuiltin, className }: PromptDiffProps) {
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => diffPromptRows(builtin, custom), [builtin, custom]);
  const stats = useMemo(() => diffStats(rows), [rows]);
  const items = useMemo<DiffItem[]>(
    () => (expanded ? rows.map((row) => ({ type: "row" as const, row })) : collapseDiff(rows)),
    [expanded, rows],
  );
  const hasGap = items.some((item) => item.type === "gap");

  return (
    <div className={cn(SHELL_CLASS, className)}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-2 py-1">
        <span className="text-xs text-muted-foreground tabular-nums">
          +{stats.added} · -{stats.removed}
        </span>
        {stats.added === 0 && stats.removed === 0 && (
          <span className="text-xs text-muted-foreground">与内置完全一致</span>
        )}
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
          {onCopyBuiltin !== undefined && (
            <Button size="small" type="text" onClick={onCopyBuiltin}>
              复制内置原文
            </Button>
          )}
        </div>
      </div>
      <div role="group" aria-label="与内置原文的差异" className={BODY_CLASS}>
        {items.map((item, index) =>
          item.type === "gap" ? (
            <Gap key={`gap-${index}`} count={item.count} onExpand={() => setExpanded(true)} />
          ) : (
            <Row key={`row-${index}`} row={item.row} />
          ),
        )}
      </div>
    </div>
  );
}