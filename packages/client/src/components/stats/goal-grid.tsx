import { cn } from "../../lib/utils";
import { GOAL_GRID_CELLS, goalGridFilled, goalPercent } from "../../lib/writing-goal";

export interface GoalGridProps {
  chars: number;
  goal: number;
  className?: string;
}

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
