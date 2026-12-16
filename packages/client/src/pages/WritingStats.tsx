import { useMemo, useState } from "react";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Skeleton, Switch } from "antd";
import type { WritingStatsRes } from "@whispering233/ai-editor-shared";
import { ApiError, getWritingStats } from "../lib/api";
import {
  charsByDate,
  dateKey,
  daysInMonth,
  formatChars,
  monthSummary,
  parseDateKey,
  WRITING_TREND_RANGES,
  type WritingTrendKey,
} from "../lib/writing-stats";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { MonthCalendar } from "@/components/stats/month-calendar";
import { DailyBars } from "@/components/stats/daily-bars";
import { YearHeatmap } from "@/components/stats/year-heatmap";
import { GoalCard } from "@/components/stats/goal-card";
import { useProjectStore } from "../stores/project";
import { useCancellableEffect } from "../hooks/use-cancellable-effect";
import { useWritingSessionStore } from "../stores/writing-session";

const METRIC_LABELS = ["今日", "本月", "累计", "码字天数"] as const;

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <SectionCard>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl tabular-nums">{formatChars(value)}</div>
    </SectionCard>
  );
}

function StatsHudCard() {
  const hudEnabled = useWritingSessionStore((s) => s.hudEnabled);
  const setHudEnabled = useWritingSessionStore((s) => s.setHudEnabled);
  return (
    <SectionCard
      title="悬浮面板"
      action={
        <Switch
          size="small"
          checked={hudEnabled}
          onChange={setHudEnabled}
          aria-label="码字统计悬浮面板"
        />
      }
    >
      <div className="text-xs text-muted-foreground">
        关闭后写作页右下角的统计入口与面板一起隐藏，可在本页重新打开
      </div>
    </SectionCard>
  );
}

function StatsSkeleton() {
  return (
    <div className="@container flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 @min-[720px]:grid-cols-4">
        {METRIC_LABELS.map((label) => (
          <SectionCard key={label}>
            <Skeleton active title={false} paragraph={{ rows: 1 }} />
          </SectionCard>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 @min-[720px]:grid-cols-[320px_minmax(0,1fr)]">
        <SectionCard title="码字日历">
          <Skeleton active title={false} paragraph={{ rows: 6 }} />
        </SectionCard>
        <SectionCard title="码字趋势">
          <Skeleton active title={false} paragraph={{ rows: 4 }} />
        </SectionCard>
      </div>
    </div>
  );
}

export default function WritingStats() {
  const config = useProjectStore((s) => s.config);
  const projectId = config?.id ?? null;
  const [stats, setStats] = useState<WritingStatsRes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [trendRange, setTrendRange] = useState<WritingTrendKey>(WRITING_TREND_RANGES[0].key);

  useCancellableEffect((isCancelled) => {
    setStats(null);
    setError(null);
    getWritingStats()
      .then((res) => {
        if (isCancelled()) return;
        setStats(res);
        setSelectedDate((previous) => previous ?? res.today);
      })
      .catch((cause) => {
        if (!isCancelled()) setError(cause instanceof ApiError ? cause.message : "加载失败，请重试");
      });
  }, [reloadTick]);

  const chars = useMemo(() => charsByDate(stats?.days ?? []), [stats]);

  function handleMonthChange(year: number, monthIndex: number): void {
    if (selectedDate === null) return;
    const day = Math.min(parseDateKey(selectedDate).day, daysInMonth(year, monthIndex));
    setSelectedDate(dateKey(year, monthIndex, day));
  }

  const todayParts = stats === null ? null : parseDateKey(stats.today);
  const thisMonth =
    stats === null || todayParts === null
      ? 0
      : monthSummary(chars, todayParts.year, todayParts.monthIndex).chars;
  const values: Record<(typeof METRIC_LABELS)[number], number> | null =
    stats === null
      ? null
      : {
          今日: chars.get(stats.today) ?? 0,
          本月: thisMonth,
          累计: stats.totalChars,
          码字天数: stats.totalDays,
        };
  const effectiveDate = selectedDate ?? stats?.today ?? null;
  const cursor = effectiveDate === null ? null : parseDateKey(effectiveDate);
  const empty = stats !== null && stats.days.length === 0;

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="码字统计"
        description={
          <span className="text-xs text-muted-foreground">按天累计新增正文字数 · 删除不扣减</span>
        }
      />

      {error !== null && (
        <ErrorBanner
          className="mb-2"
          message={error}
          onRetry={() => setReloadTick((tick) => tick + 1)}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="mb-4">
          <StatsHudCard />
        </div>
        {stats === null ? (
          <>
            {error === null && <StatsSkeleton />}
          </>
        ) : (
          cursor !== null && (
              <div className="@container flex flex-col gap-4">
                {values !== null && (
                  <div className="grid grid-cols-2 gap-3 @min-[720px]:grid-cols-4">
                    {METRIC_LABELS.map((label) => (
                      <StatCard key={label} label={label} value={values[label]} />
                    ))}
                  </div>
                )}

                <GoalCard days={stats.days} today={stats.today} projectId={projectId} />

                <div className="grid grid-cols-1 gap-4 @min-[720px]:grid-cols-[320px_minmax(0,1fr)]">
                  {empty ? (
                    <>
                      <EmptyState padding="sm">还没有码字记录</EmptyState>
                      <EmptyState padding="sm">保存章正文后开始统计</EmptyState>
                    </>
                  ) : (
                    <>
                      <MonthCalendar
                        year={cursor.year}
                        monthIndex={cursor.monthIndex}
                        charsByDate={chars}
                        today={stats.today}
                        selectedDate={effectiveDate ?? stats.today}
                        onMonthChange={handleMonthChange}
                        onSelectDate={setSelectedDate}
                      />
                      <DailyBars
                        days={stats.days}
                        today={stats.today}
                        range={trendRange}
                        onRangeChange={setTrendRange}
                      />
                      <div className="@min-[720px]:col-span-2">
                        <YearHeatmap
                          charsByDate={chars}
                          today={stats.today}
                          selectedDate={effectiveDate ?? stats.today}
                          onSelectDate={setSelectedDate}
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            )
        )}
      </div>
    </section>
  );
}