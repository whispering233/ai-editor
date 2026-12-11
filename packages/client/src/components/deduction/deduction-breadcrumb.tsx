// 路径面包屑（见 docs/ui/DESIGN.md「deduction-page」）：**回溯的唯一入口**——每级 = 该轮被选中候选的走向标签（未选 = 「未选」灰字）。
// 点任一级 = 回看那一轮（三列换成它的三个候选），**不显示未选中的兄弟**；只有一轮时不渲染这一行。
// **整条路径恒渲染**（`RefChip`）、当前级用 `tone="primary"` 标出——只裁到「当前级」会让回溯变成死路。
// 回溯是**页内导航**：轮次不进 URL（URL 只到 session 粒度），也不写 localStorage。
import { Fragment } from "react";
import type { DeductionPath } from "@/lib/deduction-path";
import { RefChip } from "../ui/ref-chip";

export interface DeductionBreadcrumbProps {
  path: DeductionPath;
  /** 当前展示的轮次 id（= 三列内容所属轮次） */
  currentRoundId: string;
  /** 点某一级：回看该轮 */
  onSelectRound: (roundId: string) => void;
}

export function DeductionBreadcrumb({
  path,
  currentRoundId,
  onSelectRound,
}: DeductionBreadcrumbProps) {
  if (path.levels.length <= 1) return null;
  return (
    <nav aria-label="推演路径" className="flex shrink-0 items-center gap-1 overflow-x-auto pb-1">
      {path.levels.map((level, index) => {
        const current = level.round.id === currentRoundId;
        const label = level.selected?.label ?? "未选";
        return (
          <Fragment key={level.round.id}>
            {index > 0 && (
              <span aria-hidden className="shrink-0 text-xs text-muted-foreground">
                ›
              </span>
            )}
            <RefChip
              tone={current ? "primary" : level.selected === null ? "muted" : "default"}
              title={`第 ${index + 1} 轮 · ${label}`}
              className="shrink-0"
              onClick={() => onSelectRound(level.round.id)}
            >
              {label}
            </RefChip>
          </Fragment>
        );
      })}
    </nav>
  );
}