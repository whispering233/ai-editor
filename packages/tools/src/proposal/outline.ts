import { assertCanHold } from "@whispering233/ai-editor-db";
import type {
  ProposeDeleteNodeArgs,
  ProposeMoveNodeArgs,
  ProposeOutlineNodeArgs,
  ProposeUpdateOutlineNodeArgs,
} from "../schemas/index.js";
import type { ToolContext } from "../context.js";
import {
  buildProposal,
  proposalRun,
  refOutlineNode,
  refOutlineNodeExists,
  requireChapterNode,
  requireOutlineNode,
  type Proposal,
  type ProposalReference,
} from "./types.js";

export function buildProposeOutlineNode(ctx: ToolContext, args: ProposeOutlineNodeArgs): Proposal {
  const references: ProposalReference[] = [];
  if (args.parent_id === undefined) {
    assertCanHold("root", args.type);
  } else {
    const parent = requireOutlineNode(ctx, args.parent_id);
    assertCanHold(parent.type, args.type);
    references.push(refOutlineNodeExists(parent));
  }
  return buildProposal(
    ctx,
    "propose_outline_node",
    { type: args.type, title: args.title, ...(args.parent_id === undefined ? {} : { parent_id: args.parent_id }) },
    references,
    `新增大纲节点「${args.title}」（${args.type}${args.parent_id === undefined ? "，挂根" : `，挂 ${args.parent_id}`}）`,
  );
}

export const runProposeOutlineNode = proposalRun(buildProposeOutlineNode);

export function buildProposeMoveNode(ctx: ToolContext, args: ProposeMoveNodeArgs): Proposal {
  const node = requireOutlineNode(ctx, args.node_id);
  const references = [refOutlineNode(node)];
  let parentLabel = "树根";
  if (args.parent_id === "root") {
    assertCanHold("root", node.type);
  } else {
    const parent = requireOutlineNode(ctx, args.parent_id);
    assertCanHold(parent.type, node.type);
    references.push(refOutlineNodeExists(parent));
    parentLabel = `「${parent.title}」`;
  }
  return buildProposal(
    ctx,
    "propose_move_node",
    { node_id: args.node_id, parent_id: args.parent_id, order: args.order },
    references,
    `移动节点「${node.title}」到${parentLabel}下第 ${args.order} 位`,
  );
}

export const runProposeMoveNode = proposalRun(buildProposeMoveNode);

export function buildProposeDeleteNode(ctx: ToolContext, args: ProposeDeleteNodeArgs): Proposal {
  const node = requireOutlineNode(ctx, args.node_id);
  return buildProposal(
    ctx,
    "propose_delete_node",
    { node_id: args.node_id },
    [refOutlineNode(node)],
    `删除大纲节点「${node.title}」（${node.type}，含子树，软删可还原）`,
  );
}

export const runProposeDeleteNode = proposalRun(buildProposeDeleteNode);

export function buildProposeUpdateOutlineNode(ctx: ToolContext, args: ProposeUpdateOutlineNodeArgs): Proposal {
  const hasResultSummary = args.patches.result_summary !== undefined;
  const node = hasResultSummary
    ? requireChapterNode(ctx, args.node_id, "实际摘要")
    : requireOutlineNode(ctx, args.node_id);
  const fieldCount = Object.keys(args.patches).length;
  return buildProposal(
    ctx,
    "propose_update_outline_node",
    { node_id: args.node_id, patches: args.patches },
    [refOutlineNode(node)],
    `更新大纲节点「${node.title}」的 ${fieldCount} 个字段`,
  );
}

export const runProposeUpdateOutlineNode = proposalRun(buildProposeUpdateOutlineNode);
