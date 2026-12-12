import { Fragment } from "react";
import type { DeductionPath } from "@/lib/deduction-path";
import { RefChip } from "../ui/ref-chip";

export interface DeductionBreadcrumbProps {
  path: DeductionPath;
  currentRoundId: string;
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