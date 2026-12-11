// @whispering233/ai-editor-db 大纲节点的关系 / 变更计数（`GET /outline?with_metadata=true` 的统计段）
// 边界：只做 data.db 侧的批量查询；「哪些字段缺省、metadata 挂在哪」由路由层决定。三条 `GROUP BY` 查询，代价
// 与节点数无关（旧实现在 `routes/outline.ts` 里逐节点点查，千章书 ≈ 3000 次）。

import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { HOOK_RELATION_TYPES } from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { deltaRecords, relationRecords } from "../tables.js";

/** 单个大纲节点的三项计数（无记录恒 0——调用方不写 undefined / 不省略字段） */
export interface OutlineNodeCounts {
  hookCount: number;
  charCount: number;
  deltaCount: number;
}

const ZERO_COUNTS: OutlineNodeCounts = { hookCount: 0, charCount: 0, deltaCount: 0 };

/** 批量取多个大纲节点的三项计数（三条 GROUP BY，**不得**退回逐节点点查，见 AGENTS.md「数据库」）：`hookCount` = 未软删、`source_type='outline_node'` 且类型 ∈ `HOOK_RELATION_TYPES`；`charCount` = 未软删、`appears_in` 且 `target_type='outline_node'`；`deltaCount` = 未软删 `node_id` 命中。
 * 返回的 Map **只含有记录的节点**（不补齐；调用方按 {@link ZERO_COUNTS} 兜底）。 */
export function getOutlineNodeCounts(db: Db, nodeIds: readonly string[]): Map<string, OutlineNodeCounts> {
  const out = new Map<string, OutlineNodeCounts>();
  if (nodeIds.length === 0) return out;
  const ids = [...nodeIds];
  const q = queryDb(db);
  const bucket = (id: string): OutlineNodeCounts => {
    const existing = out.get(id);
    if (existing !== undefined) return existing;
    const fresh: OutlineNodeCounts = { ...ZERO_COUNTS };
    out.set(id, fresh);
    return fresh;
  };

  const hookRows = q
    .select({ id: relationRecords.source_id, c: count() })
    .from(relationRecords)
    .where(
      and(
        eq(relationRecords.source_type, "outline_node"),
        inArray(relationRecords.source_id, ids),
        inArray(relationRecords.relation_type, [...HOOK_RELATION_TYPES]),
        isNull(relationRecords.deleted_at),
      ),
    )
    .groupBy(relationRecords.source_id)
    .all();
  for (const row of hookRows) bucket(row.id).hookCount = row.c;

  const charRows = q
    .select({ id: relationRecords.target_id, c: count() })
    .from(relationRecords)
    .where(
      and(
        eq(relationRecords.target_type, "outline_node"),
        inArray(relationRecords.target_id, ids),
        eq(relationRecords.relation_type, "appears_in"),
        isNull(relationRecords.deleted_at),
      ),
    )
    .groupBy(relationRecords.target_id)
    .all();
  for (const row of charRows) bucket(row.id).charCount = row.c;

  const deltaRows = q
    .select({ id: deltaRecords.node_id, c: count() })
    .from(deltaRecords)
    .where(and(inArray(deltaRecords.node_id, ids), isNull(deltaRecords.deleted_at)))
    .groupBy(deltaRecords.node_id)
    .all();
  for (const row of deltaRows) bucket(row.id).deltaCount = row.c;

  return out;
}

/** 取某节点的计数（无记录 → 全 0 常量；路由侧一次调用即可，不必自己写兜底） */
export function countsOf(counts: ReadonlyMap<string, OutlineNodeCounts>, nodeId: string): OutlineNodeCounts {
  return counts.get(nodeId) ?? ZERO_COUNTS;
}
