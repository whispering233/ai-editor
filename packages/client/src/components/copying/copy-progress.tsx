import { formatChars } from "../../lib/writing-stats";
import { formatDuration } from "../../lib/writing-session";
import { copyProgressPercent, copyStoreSummary, type CopyStoreData } from "../../lib/copying";
import { cn } from "../../lib/utils";
import { SectionCard } from "../ui/section-card";

export function CopyProgressBar({
  percent,
  className,
}: {
  percent: number;
  className?: string;
}) {
  const clamped = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div className="h-full rounded-full bg-primary" style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function CopyProgressPanel({ pos, total }: { pos: number; total: number }) {
  const percent = copyProgressPercent(pos, total);
  return (
    <div className="flex flex-col gap-1.5">
      <CopyProgressBar percent={percent} />
      <div className="text-xs text-muted-foreground tabular-nums">
        已抄 {pos} / {total} 字 · {percent}%
      </div>
    </div>
  );
}

export interface CopyMetricsRowProps {
  elapsedMs: number;
  speed: number;
  accuracy: number;
  errorCount: number;
  todayChars: number;
  totalChars: number;
}

export function CopyMetricsRow({
  elapsedMs,
  speed,
  accuracy,
  errorCount,
  todayChars,
  totalChars,
}: CopyMetricsRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
      <span>本次用时 {formatDuration(elapsedMs)}</span>
      <span>速度 {speed} 字/分</span>
      <span>正确率 {accuracy}%</span>
      <span>错误次数 {errorCount}</span>
      <span>今日字数 {formatChars(todayChars)}</span>
      <span>累计字数 {formatChars(totalChars)}</span>
    </div>
  );
}

export function CopyStatCard({ label, value }: { label: string; value: number }) {
  return (
    <SectionCard>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl tabular-nums">{formatChars(value)}</div>
    </SectionCard>
  );
}

export function CopyStatsBar({
  store,
  todayKey,
}: {
  store: CopyStoreData;
  todayKey: string;
}) {
  const summary = copyStoreSummary(store, todayKey);
  return (
    <div className="grid grid-cols-3 gap-3">
      <CopyStatCard label="今日抄写字数" value={summary.todayChars} />
      <CopyStatCard label="累计抄写字数" value={summary.totalChars} />
      <CopyStatCard label="累计完成次数" value={summary.completions} />
    </div>
  );
}
