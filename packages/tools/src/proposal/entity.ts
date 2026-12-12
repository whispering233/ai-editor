import { getEntity } from "@whispering233/ai-editor-db";
import type { ProposeCreateEntityArgs, ProposeDeleteEntityArgs, ProposeUpdateEntityArgs } from "../schemas/index.js";
import type { ToolContext } from "../context.js";
import { buildProposal, proposalRun, refEntity, type Proposal } from "./types.js";

export function buildProposeCreateEntity(ctx: ToolContext, args: ProposeCreateEntityArgs): Proposal {
  return buildProposal(
    ctx,
    "propose_create_entity",
    { type: args.type, name: args.name, ...(args.data === undefined ? {} : { data: args.data }) },
    [],
    `创建实体「${args.name}」（${args.type}）`,
  );
}

export const runProposeCreateEntity = proposalRun(buildProposeCreateEntity);

export function buildProposeUpdateEntity(ctx: ToolContext, args: ProposeUpdateEntityArgs): Proposal {
  const entity = getEntity(ctx.db, args.entity_id);
  if (entity === null) {
    throw new Error(`实体不存在或已软删: ${args.entity_id}`);
  }
  const fieldCount = Object.keys(args.patches).length;
  return buildProposal(
    ctx,
    "propose_update_entity",
    { entity_id: args.entity_id, patches: args.patches },
    [refEntity(entity)],
    `更新实体「${entity.name}」的 ${fieldCount} 个字段`,
  );
}

export const runProposeUpdateEntity = proposalRun(buildProposeUpdateEntity);

export function buildProposeDeleteEntity(ctx: ToolContext, args: ProposeDeleteEntityArgs): Proposal {
  const entity = getEntity(ctx.db, args.entity_id);
  if (entity === null) {
    throw new Error(`实体不存在或已软删: ${args.entity_id}`);
  }
  return buildProposal(
    ctx,
    "propose_delete_entity",
    { entity_id: args.entity_id },
    [refEntity(entity)],
    `删除实体「${entity.name}」（${entity.type}，软删可还原）`,
  );
}

export const runProposeDeleteEntity = proposalRun(buildProposeDeleteEntity);
