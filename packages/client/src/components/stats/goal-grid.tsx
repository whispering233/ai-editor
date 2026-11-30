// 今日目标 10×10 进度网格（统计页与悬浮面板共用；DESIGN.md「码字统计页」→「今日目标」）。
//
// 口径（单源 = lib/writing-goal.ts）：
// - 每格 = 今日目标的 1%；已填格数 = `goalGridFilled`（floor、封顶 `GOAL_GRID_CELLS`）；
// - 已填格恒 `bg-heat-3`，空格 `bg-accent` + `rounded-sm` + hairline 描边（不靠颜色单独区分）；
// - 超额仍满格，百分比与 `+N 字` 由调用点的文字行表达。
//
// a11y：容器 `role="img"` + 一行摘要；100 个格子 `aria-hidden`、不进 Tab 序（不做 100 个焦点）。
import { cn } from "../../lib/utils";
import { GOAL_GRID_CELLS, goalGridFilled, goalPercent } from "../../lib/writing-goal";

export interface GoalGridProps {
  /** 今日字数（服务端 `days` 的今日值） */
  chars: number;
  /** 今日目标（正整数；非法值按 0 进度防御） */
  goal: number;
  /** 宽度由调用点给（统计页约 280px，悬浮面板占满内容宽） */
  className?: string;
}

/** 10×10 今日目标网格（纯展示：不请求、不落库、不可交互） */
export function GoalGrid({ chars, goal, className }: GoalGridProps) {
  const filled = goalGridFilled(chars, goal);
  const percent = goalPercent(chars, goal);
  return (
    <div
      role="img"
      aria-label={`今日目标进度 ${percent}%，已完成 ${filled} / ${GOAL_GRID_CELLS} 格`}
      className={cn("grid grid-cols-10 gap-0.5", className)}
    >
      {Array.from({ length: GOAL_GRID_CELLS }, (_, index) => (
        <div
          key={index}
          aria-hidden
          data-goal-cell={index < filled ? "filled" : "empty"}
          className={cn(
            "aspect-square rounded-sm",
            index < filled ? "bg-heat-3" : "bg-accent ring-1 ring-inset ring-border",
          )}
        />
      ))}
    </div>
  );
}
