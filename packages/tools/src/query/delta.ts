// 查询类工具：Delta（compute_state / get_delta_history）——**数据访问一律走 db 查询层，工具层无原生 SQL**。
// 累积语义 / `op=update` 校验失败跳过并标 `conflicts` / 软删过滤全在 db `computeState`，工具层只映射参数（`at_node_id` 不存在时 db 抛错 = 调用方 bug，工具层不捕获，由 executor 统一转结构化错误喂回 LLM）；`get_delta_history` 一行透传 `listDeltasByTarget`（可见性三态由 db `filterVisibleDeltas` 统一）。

import { computeState as dbComputeState, listDeltasByTarget } from "@whispering233/ai-editor-db";
import type { ComputeStateResult, DeltaRecord } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import type { ComputeStateArgs, GetDeltaHistoryArgs } from "../schemas/index.js";

// ============ compute_state ============

/** 实体到达指定节点时的累积状态（compute_state(target_type, target_id, at_node_id)）。透传 db computeState：按**章序前缀**累积已确认 Delta（状态 = 初始 data + 章序 ≤ 目标进度章的全部章；目标节点 → 进度章：
 * 章→自身、场景→所属章、卷→该卷最后一个未软删章），先按章序、同章内按 order 双层排序；plot_edge 不参与；op=update from 校验失败 **跳过该 change 并继续累积**，结果在 conflicts 中标注 { field, expected, actual }（不返回 409）；目标实体不存在/已软删 → null；at_node_id 不存在 → db 抛错。 */
export function runComputeState(ctx: ToolContext, args: ComputeStateArgs): ComputeStateResult | null {
  return dbComputeState(ctx.db, ctx.outlineDir, {
    targetType: args.target_type,
    targetId: args.target_id,
    atNodeId: args.at_node_id,
  });
}

// ============ get_delta_history ============

/** 目标实体的全部属性变更记录（get_delta_history(target_type, target_id)）。透传 db listDeltasByTarget：按 target_id 查询 + 全局 order ASC（时间序）排序 + 可见性三态过滤
 * （delta 自身 / 触发节点 / 目标端点任一软删即不可见）+ targetName 联表填充。target_type 仅由 db 侧用于判定目标端点类型（实体/大纲节点）。 */
export function runGetDeltaHistory(ctx: ToolContext, args: GetDeltaHistoryArgs): DeltaRecord[] {
  return listDeltasByTarget(ctx.db, args.target_id, ctx.outlineDir);
}
