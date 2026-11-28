// 路径面包屑（DESIGN.md `deduction-page`「路径面包屑」——**回溯的唯一入口**）
//
// - 一行水平滚动；每级 = 该轮**被选中**候选的走向标签（未选中的轮 = 「未选」灰字）
// - 点任一级 = 回看那一轮（三列换成它的三个候选）；**不显示未选中的兄弟**——要看兄弟就点它上一级回去
// - 只有一轮时不渲染这一行（没有可回看的上级）
// - 回溯是**页内导航**：轮次不进 URL（URL 只到 session 粒度），也不写 localStorage
//
// 形态 = `RefChip`（可点内联引用，体量等于周围文字）：**整条路径恒渲染**，当前展示的那一级用
// `tone="primary"` 标出（不填充、不改字号；末级 = 末轮 = 默认视图）。回看历史轮时从任一级点回末级
// 就回到最新一轮——只裁到「当前级」会让回溯变成死路（末级之后的轮次从面包屑里消失）。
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