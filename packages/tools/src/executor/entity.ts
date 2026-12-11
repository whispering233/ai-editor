// 执行类工具：实体（create_entity / update_entity / delete_entity）。与提案工具的核心差异 = **直接调 db 写层落库**（唯一写路径，确认后由 executor 门面调用），抛错即失败；**不注册 registry**（registry 是 LLM 可见工具表，执行类不暴露给 LLM）。
// 参数形态与 `proposal.args` 逐字对齐（由 `executeProposal` 按 `proposal.type` 映射后直接消费）；`update_entity` 的 patches 是 `data` **浅合并**，软删实体不可更新（`getEntity` 过滤 → null → 抛错）；`delete_entity` = 软删 + 级联关系与 Delta（可还原）。

import { createEntity, nowIso, softDeleteEntity, updateEntity } from "@whispering233/ai-editor-db";
import type { EntityType } from "@whispering233/ai-editor-shared";
import { optionalRecord, requireRecord, requireString, type ExecutorFn } from "./types.js";

/** create_entity（create_entity(type, name, data) → id） */
export const executeCreateEntity: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const row = createEntity(ctx.db, {
    type: requireString(args, "type") as EntityType, // 提案层 zod 校验（ENTITY_TYPES），此处防御
    name: requireString(args, "name"),
    data: optionalRecord(args, "data"),
  });
  return { id: row.id };
};

/** update_entity（update_entity(id, patches) → updated；patches 浅合并进 data） */
export const executeUpdateEntity: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const entityId = requireString(args, "entity_id");
  const patches = requireRecord(args, "patches");
  const row = updateEntity(ctx.db, entityId, { data: patches }); // data 浅合并（同语义）
  if (row === null) {
    throw new Error(`实体不存在或已软删: ${entityId}`);
  }
  return { id: row.id, updated: true };
};

/** delete_entity（delete_entity(id) → void；软删 + 级联，可回收站还原） */
export const executeDeleteEntity: ExecutorFn = (ctx, proposal) => {
  const entityId = requireString(proposal.args, "entity_id");
  const result = softDeleteEntity(ctx.db, entityId, nowIso());
  if (result === null) {
    throw new Error(`实体不存在或已软删: ${entityId}`);
  }
  return { id: entityId, deleted: true, cascaded: result };
};
