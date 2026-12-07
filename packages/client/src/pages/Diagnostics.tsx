// 作品体检页（小说工作区 `#/health`；DESIGN.md `diagnostics-page` / docs/api/180-api-diagnostics.md）
//
// 契约要点：
// - 页头常驻模板（`section: h-full min-h-0 flex flex-col` + 内层 `flex min-h-0 flex-1 flex-col
//   overflow-y-auto`）；单列卡片栈（`SectionCard`），不新增色值 / 字号 / 圆角 / 阴影。
// - 进入页面拉一次 `GET /diagnostics/health`；「重新检查」重拉；在途按钮 loading 防连点。
// - 失败保留旧结果，只显示 `ErrorBanner` + 重试；初载失败不挂空区块。
// - 页面只消费端点响应；投影（区块 / 引用 / 严重级文案）在 `lib/diagnostics.ts`。
import { useEffect, useRef, useState } from "react";
import { Button } from "antd";
import type { DiagnosticsHealthRes } from "@whispering233/ai-editor-shared";
import { ApiError, getDiagnosticsHealth } from "../lib/api";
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

  // 换书：先丢掉上一本书的结果（服务端 currentProject 已切，旧清单不能留在屏幕上）
  useEffect(() => {
    if (previousProject.current === projectId) return;
    previousProject.current = projectId;
    setData(null);
    setError(null);
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getDiagnosticsHealth()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((cause) => {
        // 重拉失败保留旧结果（DESIGN.md「失败保留旧结果」），只显示错误条
        if (!cancelled) setError(cause instanceof ApiError ? cause.message : "加载失败，请重试");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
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
