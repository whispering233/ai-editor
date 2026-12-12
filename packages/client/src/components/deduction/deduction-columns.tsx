import { Button } from "antd";
import type { DeductionChapter, DeductionRound } from "@whispering233/ai-editor-shared";
import {
  CHAPTER_FUNCTION_LABEL,
  CHAPTER_TENSION_LABEL,
  DEDUCTION_COLUMN_MIN_WIDTH,
} from "@whispering233/ai-editor-shared";
import { TypeChip } from "../ui/tag-chip";
import { cn } from "@/lib/utils";

const GRID_STYLE = {
  gridTemplateColumns: `repeat(auto-fit, minmax(${DEDUCTION_COLUMN_MIN_WIDTH}px, 1fr))`,
  alignItems: "start",
} as const;

export interface DeductionColumnsProps {
  round: DeductionRound;
  onSelect?: (candidateId: string) => void;
  selecting?: boolean;
}

function DeductionChapterItem({ chapter }: { chapter: DeductionChapter }) {
  return (
    <li className="flex flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1.5">
        <TypeChip tone="soft" className="min-w-14 justify-center tabular-nums">
          第{chapter.ord + 1}章
        </TypeChip>
        <span className="min-w-0 flex-1 truncate text-sm text-foreground" title={chapter.title}>
          {chapter.title}
        </span>
      </div>
      {chapter.summary !== "" && (
        <p className="line-clamp-3 text-xs text-muted-foreground" title={chapter.summary}>
          {chapter.summary}
        </p>
      )}
      {(chapter.function !== undefined || chapter.tension !== undefined) && (
        <div className="flex flex-wrap items-center gap-1">
          {chapter.function !== undefined && (
            <TypeChip>{CHAPTER_FUNCTION_LABEL[chapter.function]}</TypeChip>
          )}
          {chapter.tension !== undefined && (
            <TypeChip>张力·{CHAPTER_TENSION_LABEL[chapter.tension]}</TypeChip>
          )}
        </div>
      )}
    </li>
  );
}

export function DeductionColumns({ round, onSelect, selecting = false }: DeductionColumnsProps) {
  return (
    <div className="grid gap-3" style={GRID_STYLE}>
      {round.candidates.map((candidate) => {
        const selected = candidate.id === round.selectedCandidateId;
        return (
          <section
            key={candidate.id}
            aria-label={candidate.label}
            className={cn(
              "flex flex-col gap-2 rounded-md border bg-card p-3",
              selected ? "border-primary" : "border-border",
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                title={candidate.label}
                className={cn(
                  "min-w-0 flex-1 truncate text-sm font-medium",
                  selected ? "text-primary" : "text-foreground",
                )}
              >
                {candidate.label}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {candidate.chapters.length} 章
              </span>
            </div>
            <ol className="flex flex-col gap-2">
              {candidate.chapters.map((chapter) => (
                <DeductionChapterItem key={chapter.ord} chapter={chapter} />
              ))}
            </ol>
            {onSelect !== undefined && (
              <Button
                size="small"
                block
                className="mt-1"
                disabled={selecting || selected}
                title={selected ? "已选中这条" : undefined}
                onClick={() => onSelect(candidate.id)}
              >
                选这条
              </Button>
            )}
          </section>
        );
      })}
    </div>
  );
}