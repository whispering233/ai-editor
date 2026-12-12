import { useEffect, useState } from "react";
import { Button } from "antd";
import { formatTimestamp } from "@whispering233/ai-editor-shared";
import type { DeltaRecord } from "@whispering233/ai-editor-shared";
import { ApiError, CLIENT_NETWORK_ERROR, getDeltasByNode } from "../../lib/api";
import { targetTypeLabel } from "../../lib/delta";
import { ChangeSummary } from "./change-summary";
import { cn } from "../../lib/utils";
import { skeletonClass } from "../../lib/styles";

export function NodeDeltaList({
  nodeId,
  reloadKey,
}: {
  nodeId: string;
  reloadKey?: number;
}) {
  const [deltas, setDeltas] = useState<DeltaRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getDeltasByNode(nodeId)
      .then((res) => {
        if (cancelled) return;
        setDeltas([...res.deltas].sort((a, b) => a.order - b.order));
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nodeId, tick, reloadKey]);

  return (
    <div>
      {loading && deltas === null && error === null && (
        <div className="space-y-2 py-1">
          <div className={cn(skeletonClass, "h-4 w-2/3")} />
          <div className={cn(skeletonClass, "h-4 w-1/2")} />
        </div>
      )}

      {error !== null && (
        <div className="flex items-center gap-2 text-xs text-error-text">
          <span>
            {error === "OUTLINE_NODE_NOT_FOUND"
              ? "节点不存在（可能已被删除），变更记录不可用"
              : error === CLIENT_NETWORK_ERROR
                ? "无法连接服务，请确认 ai-editor 服务已启动"
                : "变更记录加载失败"}
          </span>
          {error !== "OUTLINE_NODE_NOT_FOUND" && (
            <Button size="small" onClick={() => setTick((t) => t + 1)}>
              重试
            </Button>
          )}
        </div>
      )}

      {!loading && error === null && deltas !== null && deltas.length === 0 && (
        <p className="py-1 text-xs text-muted-foreground">该节点没有变更记录</p>
      )}

      {!loading && error === null && deltas !== null && deltas.length > 0 && (
        <ul className="divide-y divide-hairline-soft">
          {deltas.map((d) => (
            <li key={d.id} className="py-2 first:pt-0 last:pb-0">
              <div className="flex items-baseline gap-2">
                <span
                  className="min-w-0 flex-1 truncate text-sm text-foreground"
                  title={d.description}
                >
                  {d.description}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatTimestamp(d.createdAt)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                  {targetTypeLabel(d.targetType)}《{d.targetName ?? d.targetId}》
                </span>
                <ChangeSummary changes={d.changes} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
