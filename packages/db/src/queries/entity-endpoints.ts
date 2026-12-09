// 实体端点批量状态（一次 IN 查询）：关系与 Delta 的可见性过滤共用的取数口
//
// 为什么单独一层：`relation.ts` 的 `buildEndpointContext` 与 `delta.ts` 的
// `filterVisibleDeltas` / `listDanglingDeltas` 都要「按一批实体 id 取名称与软删态」——
// 三处各写一遍时，软删判定（`deleted_at IS NOT NULL`）、名称填充（含软删实体）与
// 「查不到 = 缺失」的兜底会各自漂移。本层只**取数**，可见性判定仍留在各自调用点
// （关系按端点集合过滤、Delta 分「不可见」与「悬空原因」两种口径）。

import { inArray } from "drizzle-orm";
import { entities } from "../tables.js";
import { queryDb } from "../query-db.js";
import type { Db } from "../connection.js";

/** 实体端点现状：名称恒有（名称填充不受可见性影响，过滤在另一层）；`deletedAt` 非 null = 已软删 */
export interface EntityEndpointState {
  name: string;
  deletedAt: string | null;
}

/**
 * 按 id 批量读实体端点（一次 IN 查询）。
 * **查不到的 id 不在 Map 里**（= 已物理删，调用方按「缺失」处置）。
 * @param ids 端点 id（可含重复；空数组 → 空 Map，不查库）
 */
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
