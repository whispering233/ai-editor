import { Checkbox, InputNumber, Switch } from "antd";
import { useWritingGoal } from "../../hooks/use-writing-goal";
import { cn } from "../../lib/utils";
import {
  currentStreak,
  goalPercent,
  goalProgress,
  isValidWritingGoal,
  WRITING_GOAL_STEP,
  WRITING_WEEKDAY_INDEXES,
} from "../../lib/writing-goal";
import { formatChars, WRITING_STATS_WEEKDAYS, type WritingStatsDay } from "../../lib/writing-stats";
import { SectionCard } from "@/components/ui/section-card";
import { GoalGrid } from "./goal-grid";

const WEEKDAY_OPTIONS = WRITING_WEEKDAY_INDEXES.map((index) => ({
  value: index,
  label: `周${WRITING_STATS_WEEKDAYS[index]}`,
}));

export interface GoalCardProps {
  days: readonly WritingStatsDay[];
  today: string;
  projectId: string | null;
}

export function GoalCard({ days, today, projectId }: GoalCardProps) {
  const { preference, setGoal, setEnabled, setWritingDays } = useWritingGoal(projectId);
  const progress = goalProgress(days, today, preference.goal);
  const streak = currentStreak(days, today, preference.goal, preference.writingDays);
  const percent = goalPercent(progress.chars, preference.goal);
  const overflow = Math.max(0, progress.chars - preference.goal);

  return (
    <SectionCard
      title="今日目标"
      action={
        <Switch
          size="small"
          checked={preference.enabled}
          onChange={setEnabled}
          aria-label="每日目标"
        />
      }
    >
      {!preference.enabled ? (
        <div className="text-xs text-muted-foreground">每日目标已关闭</div>
      ) : (
        <div className="@container">
          <div className="grid grid-cols-1 gap-4 @min-[600px]:grid-cols-[280px_minmax(0,1fr)] @min-[600px]:items-start">
            <GoalGrid
              chars={progress.chars}
              goal={preference.goal}
              className="w-full max-w-[280px]"
            />

            <div className="flex min-w-0 flex-col gap-3">
              <div
                className={cn(
                  "flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums",
                  progress.reached && "text-primary",
                )}
              >
                <span>
                  {formatChars(progress.chars)} / {formatChars(preference.goal)} 字 · {percent}%
                </span>
                {overflow > 0 && <span>+{formatChars(overflow)} 字</span>}
                <span>连续 {streak} 天</span>
                {progress.reached && <span aria-hidden>✓</span>}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">每日目标</span>
                <InputNumber
                  aria-label="每日目标字数"
                  style={{ width: 128 }}
                  step={WRITING_GOAL_STEP}
                  precision={0}
                  value={preference.goal}
                  suffix="字"
                  onChange={(value) => {
                    if (typeof value === "number" && isValidWritingGoal(value)) setGoal(value);
                  }}
                />
              </div>

              <div className="flex flex-col gap-1">
                <Checkbox.Group
                  options={WEEKDAY_OPTIONS}
                  value={preference.writingDays}
                  onChange={(values) =>
                    setWritingDays(
                      values.filter((value): value is number => typeof value === "number"),
                    )
                  }
                />
                <div className="text-xs text-muted-foreground">
                  未勾的日子不计入连续天数；全部不勾按每天都要写处理
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}
