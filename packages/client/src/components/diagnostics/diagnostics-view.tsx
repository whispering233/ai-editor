// 作品体检页的展示壳（纯展示，导出供 SSR 走查）：摘要 + 四个固定区块 + 全页空态。
// 数据投影在 `lib/diagnostics.ts`；本文件只管几何与语义色，不重新判定严重级。
import { CloseCircleFilled, ExclamationCircleFilled } from "@ant-design/icons";
import { formatRelativeTime } from "@whispering233/ai-editor-shared";
import type { DiagnosticsHealthRes, DiagnosticsSeverity } from "@whispering233/ai-editor-shared";
import {
  buildDiagnosticsSections,
  DIAGNOSTICS_SEVERITY_LABEL,
  type DiagnosticsRow,
} from "../../lib/diagnostics";
import { SectionCard } from "../ui/section-card";
import { EmptyState } from "../ui/empty-state";
import { RefChip } from "../ui/ref-chip";
import { SkeletonBlock } from "../ui/skeleton-block";
import { ErrorBanner } from "../ui/error-banner";

/** 严重级图标（Filled 变体 + 可访问名；颜色只走既有语义 token） */
function SeverityIcon({ severity }: { severity: DiagnosticsSeverity }) {
  const Icon = severity === "error" ? CloseCircleFilled : ExclamationCircleFilled;
  return (
    <Icon
      role="img"
      aria-label={DIAGNOSTICS_SEVERITY_LABEL[severity]}
      className={severity === "error" ? "mt-0.5 shrink-0 text-error-text" : "mt-0.5 shrink-0 text-warning-text"}
    />
  );
}

function DiagnosticsRowView({ row }: { row: DiagnosticsRow }) {
  return (
    <div className="flex items-start gap-2 border-b border-border py-2 last:border-b-0">
      <SeverityIcon severity={row.severity} />
      <div className="min-w-0 flex-1 text-sm">{row.description}</div>
      {row.refs.length > 0 && (
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {row.refs.map((ref, index) => (
            <RefChip key={`${ref.to}:${index}`} to={ref.to} title={ref.label} className="text-xs">
              {ref.label}
            </RefChip>
          ))}
        </div>
      )}
    </div>
  );
}

/** 摘要：两枚计数 + 一行扫描计数 + truncated 披露（空书也渲染） */
export function DiagnosticsSummary({ data }: { data: DiagnosticsHealthRes }) {
  return (
    <SectionCard>
      <div className="flex flex-wrap items-start gap-x-8 gap-y-2">
        <div>
          <div className="text-xs text-muted-foreground">确定矛盾</div>
          <div className="text-2xl tabular-nums text-error-text">{data.counts.error}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">待确认</div>
          <div className="text-2xl tabular-nums text-warning-text">{data.counts.warning}</div>
        </div>
        <div className="ml-auto text-right text-xs text-muted-foreground" title={data.generatedAt}>
          <div>
            实体 {data.scanned.entities} · 关系 {data.scanned.relations} · 章 {data.scanned.chapters} · 伏笔{" "}
            {data.scanned.hooks}
          </div>
          <div>检查于 {formatRelativeTime(data.generatedAt)}</div>
        </div>
      </div>
      {data.truncated && (
        <div className="mt-2 text-xs text-muted-foreground">达到扫描上限，结果可能不完整</div>
      )}
    </SectionCard>
  );
}

/** 加载骨架：摘要 + 四个区块同几何（`SkeletonBlock` 圆角与 `SectionCard` 同为 8px） */
export function DiagnosticsSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <SkeletonBlock rows={2} />
      {Array.from({ length: 4 }, (_, index) => (
        <SkeletonBlock key={index} rows={3} />
      ))}
    </div>
  );
}

/** 主视图（纯展示）：全页空态时只留摘要 + EmptyState；否则四个区块都渲染（空块给「未命中」）。
 * `error` = 重拉失败但保留旧结果时的错误条（初载失败由页面在无数据分支处理）。 */
export function DiagnosticsView({
  data,
  error = null,
  onRetry,
}: {
  data: DiagnosticsHealthRes;
  error?: string | null;
  onRetry?: () => void;
}) {
  const content =
    data.counts.total === 0 ? (
      <>
        <DiagnosticsSummary data={data} />
        <EmptyState>
          <div>当前规则集未发现问题</div>
          <div className="mt-1 text-xs text-muted-foreground">体检只跑确定性规则，不等于全文审校</div>
        </EmptyState>
      </>
    ) : (
      <>
        <DiagnosticsSummary data={data} />
        {buildDiagnosticsSections(data).map((section) => (
          <SectionCard
            key={section.key}
            title={section.title}
            action={<span className="text-xs tabular-nums text-muted-foreground">{section.rows.length}</span>}
          >
            {section.rows.length === 0 ? (
              <div className="text-xs text-muted-foreground">未命中</div>
            ) : (
              section.rows.map((row) => <DiagnosticsRowView key={row.key} row={row} />)
            )}
          </SectionCard>
        ))}
      </>
    );

  return (
    <div className="flex flex-col gap-3">
      {error !== null && <ErrorBanner message={error} onRetry={onRetry} />}
      {content}
    </div>
  );
}
