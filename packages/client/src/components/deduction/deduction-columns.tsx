// 三列对照（DESIGN.md `deduction-page`「三列对照」）
//
// - 容器 = `grid` + `repeat(auto-fit, minmax({DEDUCTION_COLUMN_MIN_WIDTH}px, 1fr))` + `gap-3`：
//   列宽下限是 shared 常量（**页面不写死像素**）。**宽度只决定排几列**——够宽三列并排，
//   不够自然折成两列 / 一列堆叠；不弹 Segmented、不做列内滚动（整块工作台纵向滚动，列顶对齐）。
// - 列头 = 走向标签（14px 单行截断 + `title` 全文）+ 右端 `N 章`；列体 = 章骨架条目；
//   列底 = 「选这条」（`button-default`，整列等宽）。
// - **只有末轮才渲染「选这条」**：调用方回看历史轮时不传 `onSelect`（三列只读）——
//   select 端点也只接受末轮（140 文档），UI 不留必定 400 的入口。
// - 已选中列 = 1px `{colors.primary}` 描边 + 列头随主色（不填充、不改字号）。
// - 三列只读：候选不可编辑（70-deduction.md §2）——要改就「选这条 → 存为副大纲」再改。
import { Button } from "antd";
import type { DeductionChapter, DeductionRound } from "@whispering233/ai-editor-shared";
import {
  CHAPTER_FUNCTION_LABEL,
  CHAPTER_TENSION_LABEL,
  DEDUCTION_COLUMN_MIN_WIDTH,
} from "@whispering233/ai-editor-shared";
import { TypeChip } from "../ui/tag-chip";
import { cn } from "@/lib/utils";

/** 列宽下限交给 `minmax()`（shared 常量单源） */
const GRID_STYLE = {
  gridTemplateColumns: `repeat(auto-fit, minmax(${DEDUCTION_COLUMN_MIN_WIDTH}px, 1fr))`,
  alignItems: "start",
} as const;

export interface DeductionColumnsProps {
  round: DeductionRound;
  /** 末轮才传：点「选这条」提交该列候选；不传 = 历史轮回看（三列只读，列底不渲染按钮） */
  onSelect?: (candidateId: string) => void;
  /** 选中提交在途：列底按钮禁用（防连点） */
  selecting?: boolean;
}

/** 一条章骨架（章号 = 候选内序号 1-based；摘要最多 3 行，`title` 给全文） */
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

/** 三列对照（候选数由服务端固定，本组件按数组渲染，不补不裁） */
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