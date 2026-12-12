import { getRelation } from "@whispering233/ai-editor-db";
import {
  ENTITY_TYPE_LABELS,
  HOOK_RELATION_TYPES,
  OUTLINE_NODE_TYPE_LABELS,
  RELATION_TYPE_META,
  relationTypeAllowedFor,
} from "@whispering233/ai-editor-shared";
import type { RelationEndpointRef, RelationType } from "@whispering233/ai-editor-shared";
import type { ProposeAddRelationArgs, ProposeRemoveRelationArgs } from "../schemas/index.js";
import type { ToolContext } from "../context.js";
import { buildProposal, proposalRun, refRelation, requireChapterNode, resolveEndpoint, type Proposal } from "./types.js";

function endpointLabel(endpoint: RelationEndpointRef): string {
  if (endpoint.type === "*") return "任意端点";
  if (endpoint.type !== "outline_node") return ENTITY_TYPE_LABELS[endpoint.type] ?? endpoint.type;
  return endpoint.nodeType === undefined
    ? "大纲节点"
    : (OUTLINE_NODE_TYPE_LABELS[endpoint.nodeType as keyof typeof OUTLINE_NODE_TYPE_LABELS] ?? "大纲节点");
}

function relationLabel(type: string): string {
  return RELATION_TYPE_META[type as RelationType]?.label ?? type;
}

export function buildProposeAddRelation(ctx: ToolContext, args: ProposeAddRelationArgs): Proposal {
  const source = resolveEndpoint(ctx, args.source);
  const target = resolveEndpoint(ctx, args.target);
  if ((HOOK_RELATION_TYPES as readonly string[]).includes(args.type)) {
    if (source.type !== "outline_node") {
      throw new Error(`伏笔关系（${args.type}）的源端须为章大纲节点，当前为 ${source.type}: ${args.source}`);
    }
    requireChapterNode(ctx, args.source);
  }
  const from: RelationEndpointRef = { type: source.type as RelationEndpointRef["type"], nodeType: source.nodeType };
  const to: RelationEndpointRef = { type: target.type as RelationEndpointRef["type"], nodeType: target.nodeType };
  if (!relationTypeAllowedFor(args.type, from, to)) {
    throw new Error(`「${relationLabel(args.type)}」不能用于 ${endpointLabel(from)} → ${endpointLabel(to)}`);
  }
  const executeArgs: Record<string, unknown> = {
    source_type: source.type,
    source_id: args.source,
    target_type: target.type,
    target_id: args.target,
    relation_type: args.type,
    ...(args.metadata === undefined ? {} : { metadata: args.metadata }),
  };
  return buildProposal(
    ctx,
    "propose_add_relation",
    executeArgs,
    [source.ref, target.ref],
    `新增关系: ${args.source} —${args.type}→ ${args.target}`,
  );
}

export const runProposeAddRelation = proposalRun(buildProposeAddRelation);

export function buildProposeRemoveRelation(ctx: ToolContext, args: ProposeRemoveRelationArgs): Proposal {
  const relation = getRelation(ctx.db, args.relation_id, ctx.outlineDir);
  if (relation === null) {
    throw new Error(`关系不存在或不可见: ${args.relation_id}`);
  }
  return buildProposal(
    ctx,
    "propose_remove_relation",
    { relation_id: args.relation_id },
    [refRelation(relation)],
    `移除关系 ${relation.source_type}/${relation.source_id} —${relation.relation_type}→ ${relation.target_type}/${relation.target_id}`,
  );
}

export const runProposeRemoveRelation = proposalRun(buildProposeRemoveRelation);
