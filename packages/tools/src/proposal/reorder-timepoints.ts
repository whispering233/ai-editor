import { listTimepoints } from "@whispering233/ai-editor-db";
import type { ProposeReorderTimepointsArgs } from "../schemas/index.js";
import type { ToolContext } from "../context.js";
import { buildProposal, proposalRun, refEntity, type Proposal } from "./types.js";

function assertTimepointSetMatches(orderedIds: string[], currentIds: string[]): void {
  const current = new Set(currentIds);
  const orderedSet = new Set(orderedIds);
  const missing = currentIds.filter((id) => !orderedSet.has(id));
  const extra = orderedIds.filter((id) => !current.has(id));
  if (orderedSet.size !== orderedIds.length || missing.length > 0 || extra.length > 0) {
    const dup = orderedSet.size !== orderedIds.length ? "（含重复）" : "";
    const brief = (ids: string[]): string =>
      ids.length === 0 ? "" : `（${ids.slice(0, 5).join(", ")}${ids.length > 5 ? "…" : ""}）`;
    throw new Error(
      `时间点集合与当前时间轴不一致${dup}: 缺失 ${missing.length} 个${brief(missing)}、多余 ${extra.length} 个${brief(extra)}`,
    );
  }
}

export function buildProposeReorderTimepoints(ctx: ToolContext, args: ProposeReorderTimepointsArgs): Proposal {
  const timepoints = listTimepoints(ctx.db);
  assertTimepointSetMatches(args.timepoint_ids, timepoints.map((t) => t.id));
  const byId = new Map(timepoints.map((t) => [t.id, t]));
  const currentIndex = new Map(timepoints.map((t, i) => [t.id, i]));
  const references = args.timepoint_ids.map((id) => refEntity(byId.get(id)!));
  const changes: string[] = [];
  for (let newPos = 0; newPos < args.timepoint_ids.length; newPos++) {
    const id = args.timepoint_ids[newPos];
    const oldPos = currentIndex.get(id)!;
    if (oldPos === newPos) continue;
    const timepoint = byId.get(id)!;
    const label = timepoint.name !== "" ? timepoint.name : id;
    changes.push(`「${label}」从第 ${oldPos + 1} 位移到第 ${newPos + 1} 位`);
  }
  return buildProposal(
    ctx,
    "propose_reorder_timepoints",
    { timepoint_ids: args.timepoint_ids },
    references,
    `按时间标签语义排序 ${timepoints.length} 个时间点`,
    { changes },
  );
}

export const runProposeReorderTimepoints = proposalRun(buildProposeReorderTimepoints);
