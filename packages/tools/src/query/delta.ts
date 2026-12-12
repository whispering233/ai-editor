import { computeState as dbComputeState, listDeltasByTarget } from "@whispering233/ai-editor-db";
import type { ComputeStateResult, DeltaRecord } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import type { ComputeStateArgs, GetDeltaHistoryArgs } from "../schemas/index.js";

export function runComputeState(ctx: ToolContext, args: ComputeStateArgs): ComputeStateResult | null {
  return dbComputeState(ctx.db, ctx.outlineDir, {
    targetType: args.target_type,
    targetId: args.target_id,
    atNodeId: args.at_node_id,
  });
}

export function runGetDeltaHistory(ctx: ToolContext, args: GetDeltaHistoryArgs): DeltaRecord[] {
  return listDeltasByTarget(ctx.db, args.target_id, ctx.outlineDir);
}
