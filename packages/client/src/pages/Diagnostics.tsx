import { useEffect, useRef, useState } from "react";
import { Button } from "antd";
import type { DiagnosticsHealthRes } from "@whispering233/ai-editor-shared";
import { ApiError, getDiagnosticsHealth } from "../lib/api";
import { useCancellableEffect } from "../hooks/use-cancellable-effect";
import { useProjectStore } from "../stores/project";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorBanner } from "@/components/ui/error-banner";
import { DiagnosticsSkeleton, DiagnosticsView } from "@/components/diagnostics/diagnostics-view";

export default function Diagnostics() {
  const projectId = useProjectStore((s) => s.config?.id ?? null);
  const [data, setData] = useState<DiagnosticsHealthRes | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const previousProject = useRef(projectId);

  useEffect(() => {
    if (previousProject.current === projectId) return;
    previousProject.current = projectId;
    setData(null);
    setError(null);
  }, [projectId]);

  useCancellableEffect((isCancelled) => {
    setLoading(true);
    setError(null);
    getDiagnosticsHealth()
      .then((res) => {
        if (!isCancelled()) setData(res);
      })
      .catch((cause) => {
        if (!isCancelled()) setError(cause instanceof ApiError ? cause.message : "加载失败，请重试");
      })
      .finally(() => {
        if (!isCancelled()) setLoading(false);
      });
  }, [reloadTick, projectId]);

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="作品体检"
        description={<span className="text-xs text-muted-foreground">确定性规则检查 · 不调用 AI · 不会修改数据</span>}
        action={
          <Button size="small" loading={loading} onClick={() => setReloadTick((tick) => tick + 1)}>
            重新检查
          </Button>
        }
      />

      {data === null && error !== null && (
        <ErrorBanner
          className="mb-3"
          message={error}
          onRetry={() => setReloadTick((tick) => tick + 1)}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {data !== null ? (
          <DiagnosticsView
            data={data}
            error={error}
            onRetry={() => setReloadTick((tick) => tick + 1)}
          />
        ) : loading ? (
          <DiagnosticsSkeleton />
        ) : null}
      </div>
    </section>
  );
}
