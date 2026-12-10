// @whispering233/ai-editor-db 伏笔执行器的幂等查询（自 packages/tools 下沉，2026-11）
//
// 边界：只做 data.db 侧查询，不承载 HTTP / 工具语义——调用方（tools 执行器）据返回值决定
// 「复用已有记录」还是「新建一条」。SQL 语义与原实现逐字一致（含 deleted_at 过滤与排序）。

import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { deltaRecords, relationRecords } from "../tables.js";
import { parseChanges } from "./delta.js";

/** 幂等查询（advance / resolve）：同 `(node_id, hook_id, relation_type)` 已有**未软删**记录 → 返回其 id（重复确认 / 重复提案均不重复推进；
 * 含端点软删后还原的记录——`deleted_at` 置 NULL 后仍命中）。 */
export function findExistingLifecycleRelation(
  db: Db,
  nodeId: string,
  hookId: string,
  relationType: string,
): string | null {
  const row = queryDb(db)
    .select({ id: relationRecords.id })
    .from(relationRecords)
    .where(
      and(
        eq(relationRecords.source_id, nodeId),
        eq(relationRecords.target_id, hookId),
        eq(relationRecords.relation_type, relationType),
        isNull(relationRecords.deleted_at),
      ),
    )
    .get();
  return row?.id ?? null;
}

/** 幂等查询（abandon）：已存在记 `status = <toStatus>` 的未软删 delta → 返回其 id（abandon 无 node_id / 关系可查，
 * 改按 delta 内容判重）。`changes` 是 JSON 文本，**逐行解析精确判定**（不用 LIKE——会误命中任意字段的该值）；坏 JSON 行由 `parseChanges` 的防御口径跳过。 */
export function findExistingStatusDeltaId(db: Db, hookId: string, toStatus: string): string | null {
  const rows = queryDb(db)
    .select({ id: deltaRecords.id, changes: deltaRecords.changes })
    .from(deltaRecords)
    .where(and(eq(deltaRecords.target_id, hookId), isNull(deltaRecords.deleted_at)))
    .orderBy(desc(deltaRecords.order))
    .all();
  for (const row of rows) {
    const hit = parseChanges(row.changes).some((change) => change.field === "status" && change.to === toStatus);
    if (hit) return row.id;
  }
  return null;
}
