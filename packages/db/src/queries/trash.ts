// @whispering233/ai-editor-db 回收站数据层：实体列表 / 级联还原 / 物理清除 + 大纲子树的级联 helper（契约见 docs/api/70-api-trash.md，语义见 docs/design/10-data-model.md §6）。
// 本层只做 data.db 侧原子操作——「先 DB 后 JSON」写序、祖先链 409、与「purge 仅用于回收站清理」的拦截都在路由层，本层不校验；可见性过滤归查询层（restore 全部还原，端点还原后自动可见）。常规查询默认过滤软删，**回收站 API 是访问软删对象的唯一入口**。
// **全部查询经 queryDb 走 drizzle 构建器**；withTransaction 的 native 事务与 builder **连接级共享**，故同一连接上执行的语句仍在事务边界内。

import type { EntityType } from "@whispering233/ai-editor-shared";
import { eq, and, isNull, isNotNull, or, desc, inArray } from "drizzle-orm";
import { deltaRecords, entities, relationRecords } from "../tables.js";
import { nowIso } from "../storage/atomic.js";
import { withTransaction, type Db } from "../connection.js";
import { queryDb } from "../query-db.js";

/** 回收站实体条目（GET /api/v1/trash entities 项） */
export interface DeletedEntityInfo {
  id: string;
  type: EntityType;
  name: string;
  deletedAt: string;
}

/** 回收站列表（实体侧，`GET /api/v1/trash`）：`deleted_at IS NOT NULL`，按 `deleted_at` 倒序（ISO 字典序 = 时间序，与 `listDeletedNodes` 同口径）。 */
export function listDeletedEntities(db: Db): DeletedEntityInfo[] {
  const q = queryDb(db);
  const rows = q
    .select({ id: entities.id, type: entities.type, name: entities.name, deletedAt: entities.deleted_at })
    .from(entities)
    .where(isNotNull(entities.deleted_at))
    .orderBy(desc(entities.deleted_at))
    .all();
 // drizzle 行映射：字段即 Shared 形态（snake→camel 在 select 别名处完成）
  return rows.map((r) => ({ id: r.id, type: r.type as EntityType, name: r.name, deletedAt: r.deletedAt as string }));
}

/** 还原软删实体（`POST /api/v1/trash/entity/:type/:id/restore`）：自身 + 关联关系（source 或 target 命中）+ 关联 Delta **全部还原**，`updated_at` 一并刷新（还原后基于旧快照的提案必然 PROPOSAL_STALE）。
 * 单库事务；幂等——不存在 / 类型不匹配 / 未软删 → null 且零副作用（存在性检查与级联 UPDATE 均限定 `deleted_at IS NOT NULL`）。 */
export function restoreEntity(
  db: Db,
  type: EntityType,
  id: string,
): { restoredRelations: number; restoredDeltas: number } | null {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const exists = q
      .select({ id: entities.id })
      .from(entities)
      .where(and(eq(entities.id, id), eq(entities.type, type), isNotNull(entities.deleted_at)))
      .get();
    if (exists === undefined) return null;
    const rel = q
      .update(relationRecords)
      .set({ deleted_at: null })
      .where(and(isNotNull(relationRecords.deleted_at), or(eq(relationRecords.source_id, id), eq(relationRecords.target_id, id))))
      .run();
    const delta = q
      .update(deltaRecords)
      .set({ deleted_at: null })
      .where(and(isNotNull(deltaRecords.deleted_at), eq(deltaRecords.target_id, id)))
      .run();
    q.update(entities)
      .set({ deleted_at: null, updated_at: nowIso() })
      .where(eq(entities.id, id))
      .run();
    return { restoredRelations: rel.changes, restoredDeltas: delta.changes };
  });
}

/** 物理清除软删实体（`DELETE /api/v1/trash/entity/:type/:id`）：不可恢复——实体本体 + 关联 relations + deltas，单库事务；不存在 / 类型不匹配 → null。本层**不校验「必须已软删」**（该拦截在路由层，同 outline purge 的 isSoftDeleted），**不得**在此重判。 */
export function purgeEntity(db: Db, type: EntityType, id: string): true | null {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const exists = q.select({ id: entities.id }).from(entities).where(and(eq(entities.id, id), eq(entities.type, type))).get();
    if (exists === undefined) return null;
    q.delete(relationRecords).where(or(eq(relationRecords.source_id, id), eq(relationRecords.target_id, id))).run();
    q.delete(deltaRecords).where(eq(deltaRecords.target_id, id)).run();
    q.delete(entities).where(eq(entities.id, id)).run();
    return true;
  });
}

/** purge 前置守卫的三态（**查询在 db 层，HTTP 语义在路由层**：missing → 404、active → 400） */
export type EntityPurgeState = "missing" | "active" | "deleted";

/** purge 前的实体状态查询（未软删对象拒绝物理清除，防误调把未进回收站的数据删掉）。
 * 与 outline purge 路由的 isSoftDeleted 拦截同构——本层只报状态，不抛错。 */
export function getEntityPurgeState(db: Db, type: EntityType, id: string): EntityPurgeState {
  const row = queryDb(db)
    .select({ deletedAt: entities.deleted_at })
    .from(entities)
    .where(and(eq(entities.id, id), eq(entities.type, type)))
    .get();
  if (row === undefined) return "missing";
  return row.deletedAt === null ? "active" : "deleted";
}

/** 级联还原子树关联的 relation / delta（全部还原，不因另一端仍软删而跳过；含 `plot_edge` 画布连线）——返回实际还原行数（`UPDATE.changes`）。 */
export function cascadeRestore(db: Db, subtreeIds: string[]): { relations: number; deltas: number } {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const rel = q
      .update(relationRecords)
      .set({ deleted_at: null })
      .where(and(isNotNull(relationRecords.deleted_at), or(inArray(relationRecords.source_id, subtreeIds), inArray(relationRecords.target_id, subtreeIds))))
      .run();
    const delta = q
      .update(deltaRecords)
      .set({ deleted_at: null })
      .where(and(isNotNull(deltaRecords.deleted_at), inArray(deltaRecords.node_id, subtreeIds)))
      .run();
    return { relations: rel.changes, deltas: delta.changes };
  });
}

/** 级联软删子树关联的 relation / delta（时间由调用方给）；幂等 = UPDATE 限定 `deleted_at IS NULL`、空子树 `inArray(…, [])` 恒假。
 * 写序不变式：本函数是「先 DB 后 JSON」的第一步，JSON 侧由路由层紧接着写——**跨存储无共同事务**。 */
export function cascadeSoftDeleteRelations(
  db: Db,
  subtreeIds: string[],
  deletedAt: string,
): { relations: number; deltas: number } {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const rel = q
      .update(relationRecords)
      .set({ deleted_at: deletedAt })
      .where(
        and(
          isNull(relationRecords.deleted_at),
          or(
            inArray(relationRecords.source_id, subtreeIds),
            inArray(relationRecords.target_id, subtreeIds),
          ),
        ),
      )
      .run();
    const delta = q
      .update(deltaRecords)
      .set({ deleted_at: deletedAt })
      .where(and(isNull(deltaRecords.deleted_at), inArray(deltaRecords.node_id, subtreeIds)))
      .run();
    return { relations: rel.changes, deltas: delta.changes };
  });
}

/** 物理清除子树关联的 relation / delta（purge，不可恢复）。 */
export function cascadePurge(db: Db, subtreeIds: string[]): void {
  withTransaction(db, () => {
    const q = queryDb(db);
    q.delete(relationRecords)
      .where(or(inArray(relationRecords.source_id, subtreeIds), inArray(relationRecords.target_id, subtreeIds)))
      .run();
    q.delete(deltaRecords).where(inArray(deltaRecords.node_id, subtreeIds)).run();
  });
}