import { useEffect, useState } from "react";
import { Button, Select } from "antd";
import { SectionCard } from "@/components/ui/section-card";
import { WarningFilled } from "@ant-design/icons";
import type { ComputeStateResult, DeltaChange } from "@whispering233/ai-editor-shared";
import { ApiError, computeDeltaState } from "../../lib/api";
import { diffStateFields, formatDeltaValue } from "../../lib/delta";
import { chapterNodeOptions } from "../../lib/outline-tree";
import { skeletonClass } from "../../lib/styles";
import { cn } from "../../lib/utils";
import { useProjectStore } from "../../stores/project";
import { ChangeSummary } from "./change-summary";

export function ComputePreview({
  type,
  id,
  currentData,
  deltaCount,
}: {
  type: string;
  id: string;
  currentData: Record<string, unknown>;
  deltaCount: number;
}) {
  const outline = useProjectStore((s) => s.outline);
  const config = useProjectStore((s) => s.config);
  const loadOutline = useProjectStore((s) => s.loadOutline);

  const [atNodeId, setAtNodeId] = useState<string>(() => {
    const cp = useProjectStore.getState().config?.currentPosition ?? "";
    const tree = useProjectStore.getState().outline;
    return cp !== "" && chapterNodeOptions(tree).some((o) => o.id === cp) ? cp : "";
  });
  const [computing, setComputing] = useState(false);
  const [result, setResult] = useState<ComputeStateResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAtNodeId((prev) => {
      if (prev !== "") return prev;
      const cp = config?.currentPosition ?? "";
      return cp !== "" && chapterNodeOptions(outline).some((o) => o.id === cp) ? cp : "";
    });
  }, [config?.currentPosition, outline]);

  const options = chapterNodeOptions(outline);
  const nodeTitles = new Map(options.map((o) => [o.id, o.label]));

  async function handleCompute() {
    if (!atNodeId || computing) return;
    setComputing(true);
    setError(null);
    try {
      const res = await computeDeltaState({
        target_type: type,
        target_id: id,
        at_node_id: atNodeId,
      });
      setResult(res);
    } catch (err) {
      setResult(null);
      if (err instanceof ApiError && err.code === "OUTLINE_NODE_NOT_FOUND") {
        setError("该节点已不存在，请重新选择进度节点");
      } else {
        setError(
          err instanceof ApiError ? err.message : "无法连接服务，请确认 ai-editor 服务已启动",
        );
      }
    } finally {
      setComputing(false);
    }
  }

  return (
    <SectionCard
      className="mb-4"
      title={
        <>
          变更记录 · 状态预览
          <span className="ml-2 text-xs font-normal text-muted-foreground">{deltaCount} 条</span>
        </>
      }
    >
      {deltaCount === 0 ? (
        <p className="text-sm text-muted-foreground">暂无变更记录——实体当前状态即初始值</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">
                进度节点（到达该节点时的累积状态）
              </span>
              {outline === null ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">大纲未加载</span>
                  <Button size="small" onClick={() => void loadOutline()}>
                    加载大纲
                  </Button>
                </div>
              ) : (
                <Select
                  className="min-w-56"
                  value={atNodeId}
                  onChange={(value) => setAtNodeId(value)}
                  aria-label="进度节点"
                  options={[
                    { value: "", label: "请选择大纲节点" },
                    ...options.map((o) => ({
                      value: o.id,
                      label: `${`　`.repeat(o.depth)}${o.label}`,
                    })),
                  ]}
                />
              )}
            </div>
            <Button disabled={!atNodeId || computing} onClick={() => void handleCompute()}>
              {computing ? "计算中…" : "计算"}
            </Button>
          </div>
          {config?.currentPosition == null && (
            <p className="mt-1 text-xs text-muted-foreground">未设置阅读进度，请手动选择进度节点</p>
          )}

          {error !== null && (
            <div className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </div>
          )}

          {computing && (
            <div className="mt-3 space-y-2">
              <div className={cn(skeletonClass, "h-4 w-2/3")} />
              <div className={cn(skeletonClass, "h-4 w-1/2")} />
              <div className={cn(skeletonClass, "h-16 bg-muted/60")} />
            </div>
          )}

          {!computing && result !== null && (
            <ComputeResult result={result} currentData={currentData} nodeTitles={nodeTitles} />
          )}
        </>
      )}
    </SectionCard>
  );
}

export function ComputeResult({
  result,
  currentData,
  nodeTitles,
}: {
  result: ComputeStateResult;
  currentData: Record<string, unknown>;
  nodeTitles: Map<string, string>;
}) {
  const diffs = diffStateFields(currentData, result.state);
  const atNodeTitle = nodeTitles.get(result.atNodeId) ?? result.atNodeId;

  return (
    <div className="mt-3 space-y-3">
      {result.conflicts.length > 0 && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2">
          <div className="flex items-center gap-1.5 text-sm font-medium text-destructive">
            <WarningFilled className="shrink-0 text-sm" />
            发现 {result.conflicts.length} 处状态冲突
          </div>
          <p className="mt-0.5 text-xs text-destructive/90">
            手动编辑的数据与变更记录不一致，以下变更未应用（可直接修改当前数据，或调整变更记录）：
          </p>
          <ul className="mt-1 space-y-0.5">
            {result.conflicts.map((c, i) => (
              <li key={i} className="text-xs text-destructive">
                {c.field}：记录应为 {formatDeltaValue(c.expected)}，实际为{" "}
                {formatDeltaValue(c.actual)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">
          状态差异（相对当前数据 · 到达《{atNodeTitle}》
          {diffs.length > 0 ? `，${diffs.length} 处` : ""}）
        </h3>
        {diffs.length === 0 ? (
          <p className="text-xs text-muted-foreground">计算状态与当前数据一致</p>
        ) : (
          <ul className="space-y-1">
            {diffs.map((d) => (
              <li key={d.field} className="flex items-baseline gap-2 text-xs">
                <span className="shrink-0 font-medium text-foreground">{d.field}</span>
                <span className="text-muted-foreground">
                  {d.from === undefined ? "（无）" : formatDeltaValue(d.from)} →{" "}
                  {d.to === undefined ? "（已移除）" : formatDeltaValue(d.to)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">
          应用的变更记录（{result.appliedDeltas.length}）
        </h3>
        {result.appliedDeltas.length === 0 ? (
          <p className="text-xs text-muted-foreground">到达该节点前没有变更被应用</p>
        ) : (
          <ul className="divide-y divide-hairline-soft rounded-md border border-border">
            {result.appliedDeltas.map((d, i) => (
              <li key={i} className="px-3 py-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className="min-w-0 flex-1 truncate text-sm text-foreground"
                    title={d.description}
                  >
                    {d.description}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    《{nodeTitles.get(d.nodeId) ?? d.nodeId}》
                  </span>
                </div>
                {d.skipped !== undefined && d.skipped.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {d.skipped.map((s) => (
                      <li key={s.index} className="text-xs text-destructive">
                        {s.field}：记录应为 {formatDeltaValue(s.expected)}，实际{" "}
                        {formatDeltaValue(s.actual)}
                        （已跳过）
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-1.5">
                  <ChangeSummary
                    changes={d.changes as DeltaChange[]}
                    skipped={d.skipped?.map((s) => s.index)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
