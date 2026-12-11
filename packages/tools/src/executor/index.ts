// executor 门面：executeProposal(ctx, proposal)——提案确认后的执行入口，按 proposal.type 映射执行函数；映射关系见 docs/api/tool-calling.md §执行类（用户通过 GUI 直接操作）。
// **不注册 registry**、不暴露给 LLM 见同文件 §核心设计原则；映射表 key = `ProposalType` 字面量联合（缺键编译期报错），未知 type 抛错（防静默）；短同步事务不做中止检查。

import { createEntity, createRelation, withTransaction } from "@whispering233/ai-editor-db";
import { PROPOSAL_TOOLS } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { requireChapterNode, requireHook } from "../proposal/types.js";
import type { Proposal } from "../proposal/types.js";
import { executeAddDelta } from "./delta.js";
import { executeCreateEntity, executeDeleteEntity, executeUpdateEntity } from "./entity.js";
import { executeAddRelation, executeRemoveRelation } from "./relation.js";
import { executeCreateOutlineNode, executeDeleteNode, executeMoveNode, executeUpdateOutlineNode } from "./outline.js";
import { executeAbandonHook, executeAdvanceHook, executeResolveHook } from "./hook.js";
import { executeReorderTimepoints } from "./reorder-timepoints.js";
import { executeCreateReference } from "./reference.js";
import { optionalRecord, requireString, type ExecutorFn, type ExecutorResult } from "./types.js";

/** 提案类型字面量联合（提案类型见 `PROPOSAL_TOOLS`，常量派生——注册表/门面共用） */
export type ProposalType = (typeof PROPOSAL_TOOLS)[number];

/** 适配 propose_create_hook → 复合建 hook：create_entity(type=hook) + plants 关系一次提交 */
const executeCreateHook: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const name = requireString(args, "name");
  const data = optionalRecord(args, "data");
  const plantAtNodeId = args.plant_at_node_id === undefined ? undefined : requireString(args, "plant_at_node_id");
  return withTransaction(ctx.db, () => {
    const row = createEntity(ctx.db, { type: "hook", name, data });
    if (plantAtNodeId !== undefined) {
      requireChapterNode(ctx, plantAtNodeId); // 埋设章节点存在且未软删（伏笔锚点仅章）；createRelation 亦校验存在性
      createRelation(
        ctx.db,
        { sourceType: "outline_node", sourceId: plantAtNodeId, targetType: "hook", targetId: row.id, relationType: "plants" },
        ctx.outlineDir,
      );
    }
    return { id: row.id };
  });
};

/** 适配 propose_update_hook → update_entity：hook_id 即 entity_id（hook 是实体的一种） */
const executeUpdateHook: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const hookId = requireString(args, "hook_id");
 // 复核实体类型：委托 update_entity 前再 requireHook 一次——
 // 防御纵深，与 create_hook 适配器同风格（提案层 zod 已校验，此处防类型漂移/绕过）
  requireHook(ctx, hookId);
  return executeUpdateEntity(ctx, { ...proposal, args: { entity_id: hookId, patches: args.patches } });
};

/** 提案类型 → 执行函数映射表（门面核心）。类型安全：key 为 ProposalType 字面量联合，缺映射编译期报错；
 * values 均为 (ctx, proposal) → ExecutorResult 的执行函数/适配器。 */
const EXECUTE_BY_PROPOSAL_TYPE: Record<ProposalType, ExecutorFn> = {
  propose_create_entity: executeCreateEntity,
  propose_update_entity: executeUpdateEntity,
  propose_delete_entity: executeDeleteEntity,
  propose_add_relation: executeAddRelation,
  propose_remove_relation: executeRemoveRelation,
  propose_add_delta: executeAddDelta,
  propose_outline_node: executeCreateOutlineNode,
  propose_move_node: executeMoveNode,
  propose_delete_node: executeDeleteNode,
 // 文本更新复用 db updateOutlineNodeInfo（data 浅合并）；不新增执行类工具名（同 hook 适配器口径）
  propose_update_outline_node: executeUpdateOutlineNode,
  propose_create_hook: executeCreateHook,
  propose_update_hook: executeUpdateHook,
  propose_advance_hook: executeAdvanceHook,
  propose_resolve_hook: executeResolveHook,
  propose_abandon_hook: executeAbandonHook,
  propose_reorder_timepoints: executeReorderTimepoints, // 批量重排 sort_order（取代已废弃的 propose_reorder_events）
  propose_create_reference: executeCreateReference, // 确认后写入参考资料实体（type 缺省 material）
};

/** 执行提案（确认后调用）：按 proposal.type 映射执行函数，args 透传（已规范化为执行形态），
 * 返回执行结果（如新 id）。未知/缺失映射抛错（防静默——不该出现的提案类型说明上层调度 bug）。 */
export function executeProposal(ctx: ToolContext, proposal: Proposal): ExecutorResult {
  const fn = EXECUTE_BY_PROPOSAL_TYPE[proposal.type as ProposalType];
  if (fn === undefined) {
    throw new Error(`executeProposal: 未知提案类型 ${proposal.type}`);
  }
  return fn(ctx, proposal);
}

// 执行工具名常量再导出（校验/日志用；不注册 registry——见文件头注释）
export type { ExecutorFn, ExecutorResult } from "./types.js";
export { executeCreateEntity, executeUpdateEntity, executeDeleteEntity } from "./entity.js";
export { executeCreateReference } from "./reference.js";
export { executeAddRelation, executeRemoveRelation } from "./relation.js";
export { executeAddDelta } from "./delta.js";
export { executeCreateOutlineNode, executeMoveNode, executeDeleteNode, executeUpdateOutlineNode } from "./outline.js";
export { executeAdvanceHook, executeResolveHook, executeAbandonHook } from "./hook.js";
export { executeReorderTimepoints } from "./reorder-timepoints.js";
