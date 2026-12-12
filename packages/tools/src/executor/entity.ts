import { createEntity, nowIso, softDeleteEntity, updateEntity } from "@whispering233/ai-editor-db";
import type { EntityType } from "@whispering233/ai-editor-shared";
import { optionalRecord, requireRecord, requireString, type ExecutorFn } from "./types.js";

export const executeCreateEntity: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const row = createEntity(ctx.db, {
    type: requireString(args, "type") as EntityType,
    name: requireString(args, "name"),
    data: optionalRecord(args, "data"),
  });
  return { id: row.id };
};

export const executeUpdateEntity: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const entityId = requireString(args, "entity_id");
  const patches = requireRecord(args, "patches");
  const row = updateEntity(ctx.db, entityId, { data: patches });
  if (row === null) {
    throw new Error(`实体不存在或已软删: ${entityId}`);
  }
  return { id: row.id, updated: true };
};

export const executeDeleteEntity: ExecutorFn = (ctx, proposal) => {
  const entityId = requireString(proposal.args, "entity_id");
  const result = softDeleteEntity(ctx.db, entityId, nowIso());
  if (result === null) {
    throw new Error(`实体不存在或已软删: ${entityId}`);
  }
  return { id: entityId, deleted: true, cascaded: result };
};
