import { listTimepoints, nowIso, reorderTimepoints } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import type { Proposal } from "../proposal/types.js";
import { requireArray, type ExecutorResult } from "./types.js";

export function executeReorderTimepoints(ctx: ToolContext, proposal: Proposal): ExecutorResult {
  const raw = requireArray(proposal.args, "timepoint_ids");
  const timepointIds = raw.map((v) => {
    if (typeof v !== "string" || v === "") {
      throw new Error(`执行参数缺失或非法: timepoint_ids`);
    }
    return v;
  });
  if (timepointIds.length === 0) {
    throw new Error(`执行参数缺失或非法: timepoint_ids`);
  }
  const unique = new Set(timepointIds);
  if (unique.size !== timepointIds.length) {
    throw new Error(`时间点集合与当前时间轴不一致（含重复）: timepoint_ids`);
  }
  const currentIds = new Set(listTimepoints(ctx.db).map((t) => t.id));
  const missing = [...currentIds].filter((id) => !unique.has(id));
  const extra = timepointIds.filter((id) => !currentIds.has(id));
  if (missing.length > 0 || extra.length > 0) {
    const firstOf = (ids: string[]): string => {
      const head = ids.slice(0, 5).join(",");
      return ids.length > 5 ? `${head}…` : head;
    };
    throw new Error(
      `时间点集合与当前时间轴不一致: 缺失 ${missing.length} 个（${firstOf(missing)}）、多余 ${extra.length} 个（${firstOf(extra)}）`,
    );
  }
  const reordered = reorderTimepoints(ctx.db, timepointIds, nowIso());
  return { reordered };
}
