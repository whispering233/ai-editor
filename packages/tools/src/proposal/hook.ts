import type {
  ProposeAbandonHookArgs,
  ProposeAdvanceHookArgs,
  ProposeCreateHookArgs,
  ProposeResolveHookArgs,
  ProposeUpdateHookArgs,
} from "../schemas/index.js";
import type { ToolContext } from "../context.js";
import { buildProposal, proposalRun, refEntity, refOutlineNode, requireChapterNode, requireHook, type Proposal, type ProposalReference } from "./types.js";

export function buildProposeCreateHook(ctx: ToolContext, args: ProposeCreateHookArgs): Proposal {
  const references: ProposalReference[] = [];
  if (args.plant_at_node_id !== undefined) {
    references.push(refOutlineNode(requireChapterNode(ctx, args.plant_at_node_id)));
  }
  return buildProposal(
    ctx,
    "propose_create_hook",
    {
      name: args.name,
      ...(args.data === undefined ? {} : { data: args.data }),
      ...(args.plant_at_node_id === undefined ? {} : { plant_at_node_id: args.plant_at_node_id }),
    },
    references,
    `创建伏笔「${args.name}」`,
  );
}

export const runProposeCreateHook = proposalRun(buildProposeCreateHook);

export function buildProposeUpdateHook(ctx: ToolContext, args: ProposeUpdateHookArgs): Proposal {
  const hook = requireHook(ctx, args.hook_id);
  const fieldCount = Object.keys(args.patches).length;
  return buildProposal(
    ctx,
    "propose_update_hook",
    { hook_id: args.hook_id, patches: args.patches },
    [refEntity(hook)],
    `更新伏笔「${hook.name}」的 ${fieldCount} 个字段`,
  );
}

export const runProposeUpdateHook = proposalRun(buildProposeUpdateHook);

export function buildProposeAdvanceHook(ctx: ToolContext, args: ProposeAdvanceHookArgs): Proposal {
  const hook = requireHook(ctx, args.hook_id);
  const node = requireChapterNode(ctx, args.node_id);
  return buildProposal(
    ctx,
    "propose_advance_hook",
    { hook_id: args.hook_id, node_id: args.node_id, description: args.description },
    [refEntity(hook), refOutlineNode(node)],
    `推进伏笔「${hook.name}」到节点 ${args.node_id}`,
  );
}

export const runProposeAdvanceHook = proposalRun(buildProposeAdvanceHook);

export function buildProposeResolveHook(ctx: ToolContext, args: ProposeResolveHookArgs): Proposal {
  const hook = requireHook(ctx, args.hook_id);
  const node = requireChapterNode(ctx, args.node_id);
  return buildProposal(
    ctx,
    "propose_resolve_hook",
    { hook_id: args.hook_id, node_id: args.node_id, description: args.description },
    [refEntity(hook), refOutlineNode(node)],
    `回收伏笔「${hook.name}」于节点 ${args.node_id}`,
  );
}

export const runProposeResolveHook = proposalRun(buildProposeResolveHook);

export function buildProposeAbandonHook(ctx: ToolContext, args: ProposeAbandonHookArgs): Proposal {
  const hook = requireHook(ctx, args.hook_id);
  return buildProposal(
    ctx,
    "propose_abandon_hook",
    { hook_id: args.hook_id, description: args.description },
    [refEntity(hook)],
    `废弃伏笔「${hook.name}」`,
  );
}

export const runProposeAbandonHook = proposalRun(buildProposeAbandonHook);
