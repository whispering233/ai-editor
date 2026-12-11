// 实体端点批量状态（一次 IN 查询）：关系与 Delta 的可见性过滤共用的取数口。
// 单独一层是因为 `relation.ts` 的 `buildEndpointContext` 与 `delta.ts` 的 `filterVisibleDeltas` / `listDanglingDeltas` 都要「按一批实体 id 取名称与软删态」——各写一遍时软删判定、名称填充与「查不到 = 缺失」会各自漂移；本层只**取数**，可见性判定留在各调用点。

import { inArray } from "drizzle-orm";
import { entities } from "../tables.js";
import { queryDb } from "../query-db.js";
import type { Db } from "../connection.js";

/** 实体端点现状：名称恒有（名称填充不受可见性影响，过滤在另一层）；`deletedAt` 非 null = 已软删 */
export interface EntityEndpointState {
  name: string;
  deletedAt: string | null;
}

/** 按 id 批量读实体端点（一次 IN 查询，空数组不查库）：**查不到的 id 不在 Map 里**（= 已物理删，调用方按「缺失」处置）；名称不受可见性影响（已软删实体照样带名）。 */
export function loadEntityEndpoints(db: Db, ids: readonly string[]): Map<string, EntityEndpointState> {
  const endpoints = new Map<string, EntityEndpointState>();
  if (ids.length === 0) return endpoints;
  const rows = queryDb(db)
    .select({ id: entities.id, name: entities.name, deleted_at: entities.deleted_at })
    .from(entities)
    .where(inArray(entities.id, [...ids]))
    .all();
  for (const row of rows) endpoints.set(row.id, { name: row.name, deletedAt: row.deleted_at });
  return endpoints;
}
