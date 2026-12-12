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

export type ProposalType = (typeof PROPOSAL_TOOLS)[number];

const executeCreateHook: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const name = requireString(args, "name");
  const data = optionalRecord(args, "data");
  const plantAtNodeId = args.plant_at_node_id === undefined ? undefined : requireString(args, "plant_at_node_id");
  return withTransaction(ctx.db, () => {
    const row = createEntity(ctx.db, { type: "hook", name, data });
    if (plantAtNodeId !== undefined) {
      requireChapterNode(ctx, plantAtNodeId);
      createRelation(
        ctx.db,
        { sourceType: "outline_node", sourceId: plantAtNodeId, targetType: "hook", targetId: row.id, relationType: "plants" },
        ctx.outlineDir,
      );
    }
    return { id: row.id };
  });
};

const executeUpdateHook: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const hookId = requireString(args, "hook_id");
  requireHook(ctx, hookId);
  return executeUpdateEntity(ctx, { ...proposal, args: { entity_id: hookId, patches: args.patches } });
};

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
  propose_update_outline_node: executeUpdateOutlineNode,
  propose_create_hook: executeCreateHook,
  propose_update_hook: executeUpdateHook,
  propose_advance_hook: executeAdvanceHook,
  propose_resolve_hook: executeResolveHook,
  propose_abandon_hook: executeAbandonHook,
  propose_reorder_timepoints: executeReorderTimepoints,
  propose_create_reference: executeCreateReference,
};

export function executeProposal(ctx: ToolContext, proposal: Proposal): ExecutorResult {
  const fn = EXECUTE_BY_PROPOSAL_TYPE[proposal.type as ProposalType];
  if (fn === undefined) {
    throw new Error(`executeProposal: 未知提案类型 ${proposal.type}`);
  }
  return fn(ctx, proposal);
}

export type { ExecutorFn, ExecutorResult } from "./types.js";
export { executeCreateEntity, executeUpdateEntity, executeDeleteEntity } from "./entity.js";
export { executeCreateReference } from "./reference.js";
export { executeAddRelation, executeRemoveRelation } from "./relation.js";
export { executeAddDelta } from "./delta.js";
export { executeCreateOutlineNode, executeMoveNode, executeDeleteNode, executeUpdateOutlineNode } from "./outline.js";
export { executeAdvanceHook, executeResolveHook, executeAbandonHook } from "./hook.js";
export { executeReorderTimepoints } from "./reorder-timepoints.js";
