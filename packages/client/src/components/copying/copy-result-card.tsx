import { Button } from "antd";
import { formatChars } from "../../lib/writing-stats";
import { formatDuration } from "../../lib/writing-session";
import { SectionCard } from "../ui/section-card";

export interface CopyResultMetrics {
  elapsedMs: number;
  speed: number;
  accuracy: number;
  errorCount: number;
  todayChars: number;
  totalChars: number;
  totalCompletions: number;
  sampleCompletions: number;
}

function ResultValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm tabular-nums">{value}</span>
    </div>
  );
}

export function CopyResultCard({
  metrics,
  onReset,
}: {
  metrics: CopyResultMetrics;
  onReset: () => void;
}) {
  return (
    <SectionCard title="本次抄写">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <ResultValue label="本次用时" value={formatDuration(metrics.elapsedMs)} />
          <ResultValue label="速度" value={`${metrics.speed} 字/分`} />
          <ResultValue label="正确率" value={`${metrics.accuracy}%`} />
          <ResultValue label="错误数" value={String(metrics.errorCount)} />
          <ResultValue label="今日字数" value={formatChars(metrics.todayChars)} />
          <ResultValue label="累计字数" value={formatChars(metrics.totalChars)} />
          <ResultValue label="累计完成次数" value={String(metrics.totalCompletions)} />
          <ResultValue label="样本完成次数" value={String(metrics.sampleCompletions)} />
        </div>
        <div className="flex justify-end">
          <Button type="primary" onClick={onReset}>
            重新抄写
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}
