import { Button } from "antd";
import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { cn } from "../../lib/utils";
import { SectionCard } from "@/components/ui/section-card";
import {
  addMonths,
  dayLabel,
  formatChars,
  monthLabel,
  monthMatrix,
  monthSummary,
  parseDateKey,
  WRITING_STATS_WEEKDAYS,
} from "../../lib/writing-stats";

const MONTH_CALENDAR_WEEKS = 6;

export interface MonthCalendarProps {
  year: number;
  monthIndex: number;
  charsByDate: ReadonlyMap<string, number>;
  today: string;
  selectedDate: string;
  onMonthChange: (year: number, monthIndex: number) => void;
  onSelectDate: (date: string) => void;
}

export function MonthCalendar({
  year,
  monthIndex,
  charsByDate,
  today,
  selectedDate,
  onMonthChange,
  onSelectDate,
}: MonthCalendarProps) {
  const cells = monthMatrix(year, monthIndex).flat();
  const gridCells: (string | null)[] = [
    ...cells,
    ...Array.from(
      { length: MONTH_CALENDAR_WEEKS * WRITING_STATS_WEEKDAYS.length - cells.length },
      () => null,
    ),
  ];
  const { chars: monthChars, activeDays } = monthSummary(charsByDate, year, monthIndex);
  const selectedChars = charsByDate.get(selectedDate) ?? 0;
  const shiftMonth = (delta: number) => {
    const next = addMonths(year, monthIndex, delta);
    onMonthChange(next.year, next.monthIndex);
  };

  return (
    <SectionCard
      title="码字日历"
      action={
        <Button size="small" onClick={() => onSelectDate(today)}>
          今天
        </Button>
      }
    >
      <div className="mb-2 flex items-center justify-between">
        <Button
          size="small"
          color="default"
          variant="text"
          icon={<LeftOutlined />}
          aria-label="上个月"
          title="上个月"
          onClick={() => shiftMonth(-1)}
        />
        <span className="text-sm whitespace-nowrap tabular-nums">{monthLabel(year, monthIndex)}</span>
        <Button
          size="small"
          color="default"
          variant="text"
          icon={<RightOutlined />}
          aria-label="下个月"
          title="下个月"
          onClick={() => shiftMonth(1)}
        />
      </div>

      <div className="grid grid-cols-7 gap-1">
        {WRITING_STATS_WEEKDAYS.map((weekday) => (
          <div key={weekday} className="text-center text-xs text-muted-foreground">
            {weekday}
          </div>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {gridCells.map((cell, index) => {
          if (cell === null)
            return <div key={`empty-${index}`} className="h-10" aria-hidden="true" />;
          const chars = charsByDate.get(cell) ?? 0;
          const selected = cell === selectedDate;
          return (
            <button
              key={cell}
              type="button"
              title={`${cell} · ${formatChars(chars)} 字`}
              aria-label={`${dayLabel(cell)} · ${formatChars(chars)} 字`}
              aria-pressed={selected}
              onClick={() => onSelectDate(cell)}
              className={cn(
                "flex h-10 min-w-0 flex-col items-center justify-center rounded-md border border-transparent text-center hover:bg-muted",
                selected && "border-primary bg-accent",
              )}
            >
              <span className="text-sm tabular-nums">{parseDateKey(cell).day}</span>
              {chars > 0 && (
                <span className="w-full truncate px-0.5 text-center text-xs text-muted-foreground tabular-nums">
                  {formatChars(chars)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/50 pt-3">
        <div>
          <div className="text-xs text-muted-foreground">选中日字数</div>
          <div className="text-sm tabular-nums">{formatChars(selectedChars)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">当月累计</div>
          <div className="text-sm tabular-nums">{formatChars(monthChars)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">当月活跃天数</div>
          <div className="text-sm tabular-nums">{activeDays}</div>
        </div>
      </div>
    </SectionCard>
  );
}