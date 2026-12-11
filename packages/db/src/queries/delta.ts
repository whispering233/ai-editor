// Delta 增查：增量插入 + 按节点查询（联表 target_name）；可见性 = 三态 AND（delta 自身 / 触发节点 / 目标端点任一软删即不可见），见 docs/design/10-data-model.md §6，表见 docs/db/10-db-novel.md「delta_records 属性变更表」。
// 级联软删 / 还原 / 补标已有实现，本模块不重复；listDeltasByNodes = 一次 IN + 一次 readOutlineFile；`order` 全局单调 = COALESCE(MAX("order"),0)+1。

import type { DeltaChange, DeltaRecord, DeltaRow, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { generateId, mapRowToDelta } from "@whispering233/ai-editor-shared";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { deltaRecords } from "../tables.js";
import { nowIso } from "../storage/atomic.js";
import { withTransaction, type Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { parseJsonArrayColumn } from "./json-columns.js";
import { findOutlineNode, readOutlineFile } from "../storage/outline.js";
import { loadEntityEndpoints } from "./entity-endpoints.js";

/** 实体端点类型集合（entities 表 type 列；其余 target_type 按大纲节点处理，relation.ts 同款约定）。含 event：
 * 虽不产生 Delta（client 下拉已过滤），但软删过滤 / targetName 联表（entities.name）/ listDanglingDeltas 必须按实体处理，否则误报 target_missing。 */
const ENTITY_TARGET_TYPES = ["character", "setting", "location", "hook", "event"] as const;

/** 行 → DeltaRow（changes JSON 解析；坏行防御同 entity.ts parseDataColumn 风格） */
function rowToDeltaRow(row: Record<string, unknown>): DeltaRow {
  return {
    id: row.id as string,
    node_id: row.node_id as string,
    target_type: row.target_type as string,
    target_id: row.target_id as string,
    changes: parseChanges(row.changes),
    description: row.description as string,
    order: row.order as number,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    deleted_at: (row.deleted_at as string | null) ?? null,
  };
}

/** changes 列：**数组语义**（非法 JSON / 非数组 → `[]`；单条坏行不打挂整表查询）。解析机制单源 = `json-columns.ts` 的 `parseJsonArrayColumn`；
 * 导出供 `queries/hook.ts` 的判重查询复用。 */
export const parseChanges = (value: unknown): DeltaChange[] =>
  parseJsonArrayColumn<DeltaChange>(value);

/** 追加入参（无 order 字段——服务端生成） */
export interface InsertDeltaInput {
 /** 触发变更的大纲节点 ID */
  nodeId: string;
  targetType: string;
  targetId: string;
  changes: DeltaChange[];
 /** 人类可读描述 */
  description: string;
}

/** 追加属性变更记录（`POST /api/v1/delta`）：`order` 服务端生成、**全局单调递增**（`COALESCE(MAX("order"),0)+1` 包在单库事务内；better-sqlite3 同步单连接下读-写无竞态）。
 * 本层**不校验**触发节点 / 目标端点的存在性（路由层负责，见 docs/db/10-db-novel.md 「delta_records 属性变更表」）。 */
export function insertDelta(db: Db, input: InsertDeltaInput): DeltaRow {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const now = nowIso();
 // order 全局单调：MAX("order") + 1（COALESCE 空表兜底为 0+1=1）。
 // 聚合无分组恒返回单行，断言结构与旧实现一致（as { next: number }）。
    const next = (
      q
        .select({ next: sql<number>`COALESCE(MAX(${deltaRecords.order}), 0) + 1` })
        .from(deltaRecords)
        .get() as { next: number }
    ).next;
    const row: DeltaRow = {
      id: generateId("delta-"),
      node_id: input.nodeId,
      target_type: input.targetType,
      target_id: input.targetId,
      changes: input.changes,
      description: input.description,
      order: next,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    q.insert(deltaRecords)
      .values({
        id: row.id,
        node_id: row.node_id,
        target_type: row.target_type,
        target_id: row.target_id,
        changes: JSON.stringify(row.changes), // text 模式：写入序列化字符串
        description: row.description,
        order: row.order,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })
      .run();
    return row;
  });
}

/** 行数组 → 可见性三态过滤（AND）+ `targetName` 联表：delta 自身未软删（SQL 已保证）、触发节点未软删（缺失视同不可见——purge 已物理清除其 Delta）、目标端点未软删（实体查一次 IN，大纲 target 缺失则不过滤但省略 name）。
 * 供 `listDeltasByNode` / `listDeltasByNodes` / `listDeltasByTarget` 共用（语义必须幂等，见 docs/design/10-data-model.md §6）；`tree` 由调用方读一次传入，避免重复 I/O。 */
function filterVisibleDeltas(db: Db, rows: Array<Record<string, unknown>>, tree: OutlineFileTree): DeltaRecord[] {
 // 目标实体端点：一次 IN 查询收集软删集合与名称映射（含软删实体——名称填充不受可见性影响，过滤在另一层；
 // relation.ts 同款取舍）；重复 target_id 用 Set 去重，避免 IN 参数重复
  const entityIds = [
    ...new Set(
      rows
        .filter((r) => (ENTITY_TARGET_TYPES as readonly string[]).includes(r.target_type as string))
        .map((r) => r.target_id as string),
    ),
  ];
  const entityEndpoints = loadEntityEndpoints(db, entityIds);

  const records: DeltaRecord[] = [];
  for (const raw of rows) {
    const row = rowToDeltaRow(raw);
 // 触发节点软删检查（触发节点软删 → 该 Delta 不可见）
    const trigger = findOutlineNode(tree, row.node_id);
    if (trigger === undefined || trigger.deleted === true) continue;
 // 目标端点软删检查
    let targetSoftDeleted: boolean;
    let targetName: string | undefined;
    if ((ENTITY_TARGET_TYPES as readonly string[]).includes(row.target_type)) {
      const endpoint = entityEndpoints.get(row.target_id);
      targetSoftDeleted = endpoint !== undefined && endpoint.deletedAt !== null;
      targetName = endpoint?.name;
    } else {
      const node = findOutlineNode(tree, row.target_id);
      targetSoftDeleted = node !== undefined && node.deleted === true;
      if (node !== undefined) targetName = node.title;
    }
    if (targetSoftDeleted) continue;
    const record = mapRowToDelta(row); // shared 映射（camelCase；targetName 可选字段另行填充）
    if (targetName !== undefined) record.targetName = targetName;
    records.push(record);
  }
  return records;
}

/** 按 id 取单条 Delta（提案快照重校验）：**只按记录级判**——自身软删即返回 null，端点可见性联动**不在此判定**（提案引用的对象是记录本身，「存在性 + 自身 `updated_at`」即足）。 */
export function getDeltaRow(db: Db, id: string): DeltaRow | null {
  const q = queryDb(db);
  const row = q
    .select()
    .from(deltaRecords)
    .where(and(eq(deltaRecords.id, id), isNull(deltaRecords.deleted_at)))
    .get();
  if (row === undefined) return null;
  return rowToDeltaRow(row);
}

/** 按触发节点查 Delta（`GET /api/v1/delta/node/:nodeId`）：SQL 按 `"order"` 递增（= computeState 同节点内的应用序），可见性三态过滤与按目标查询共用同一实现。 */
export function listDeltasByNode(db: Db, nodeId: string, outlineDir: string): DeltaRecord[] {
  const q = queryDb(db);
  const rows = q
    .select()
    .from(deltaRecords)
    .where(and(eq(deltaRecords.node_id, nodeId), isNull(deltaRecords.deleted_at)))
    .orderBy(asc(deltaRecords.order))
    .all();
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
 // 触发节点软删检查（触发节点软删 → 其全部 Delta 不可见；
 // 提前短路避免无谓的实体软删集合 IN 查询）
  const trigger = findOutlineNode(tree, nodeId);
  if (trigger === undefined || trigger.deleted === true) return [];

  return filterVisibleDeltas(db, rows, tree);
}

/** 按触发节点**批量**查 Delta（computeState 的章序前缀收集专用）：一次 `node_id IN (...)` + **一次** `readOutlineFile` 支撑全部可见性过滤——逐章调 `listDeltasByNode` 会 O(章数) 次文件读 + JSON parse。
 * 可见性三态与 `targetName` 联表和 `listDeltasByNode` **完全一致**（`filterVisibleDeltas` 共享）；**调用方负责传章 id**（层级收窄不在本函数，见 docs/design/10-data-model.md §4）；空数组 → 空结果。 */
export function listDeltasByNodes(db: Db, nodeIds: readonly string[], outlineDir: string): DeltaRecord[] {
  if (nodeIds.length === 0) return [];
  const q = queryDb(db);
  const rows = q
    .select()
    .from(deltaRecords)
    .where(and(inArray(deltaRecords.node_id, [...nodeIds]), isNull(deltaRecords.deleted_at)))
    .orderBy(asc(deltaRecords.order))
    .all();
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
 // 触发节点缺失/软删 → 该行不可见（与 listDeltasByNode 的整节点短路同结果，此处按行表达）
  const visibleRows = rows.filter((r) => {
    const trigger = findOutlineNode(tree, r.node_id as string);
    return trigger !== undefined && trigger.deleted !== true;
  });
  if (visibleRows.length === 0) return [];

  return filterVisibleDeltas(db, visibleRows, tree);
}

/** 按目标端点查 Delta（工具 `get_delta_history` 下沉）：按 `"order"` 递增（全局单调 = 创建顺序，即「按时间 / 节点排序」）；可见性过滤与 `listDeltasByNode` **完全一致**。 */
export function listDeltasByTarget(db: Db, targetId: string, outlineDir: string): DeltaRecord[] {
  const q = queryDb(db);
  const rows = q
    .select()
    .from(deltaRecords)
    .where(and(eq(deltaRecords.target_id, targetId), isNull(deltaRecords.deleted_at)))
    .orderBy(asc(deltaRecords.order))
    .all();
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
  return filterVisibleDeltas(db, rows, tree);
}

// ============ 悬空 Delta 诊断（工具 find_orphan_elements 下沉） ============

/** 悬空 Delta 的不可见原因（三态的后两态 + 脏引用兜底） */
export type DanglingDeltaReason = "trigger_missing" | "trigger_deleted" | "target_missing" | "target_deleted";

/** 悬空 Delta 记录摘要（delta 自身未软删但已不可见——「幽灵变更」） */
export interface DanglingDeltaInfo {
  id: string;
  nodeId: string;
  targetType: string;
  targetId: string;
  description: string;
  reason: DanglingDeltaReason;
}

/** 全量悬空 Delta 诊断（`find_orphan_elements` 的 `unresolved_deltas` 下沉）：delta 自身未软删、但三态可见性的后两态命中 ⇒ 该记录永不生效——`trigger_missing` / `trigger_deleted`（跨存储未级联，对象同启动一致性校验）/ `target_missing` / `target_deleted`。
 * 软删自身的 delta（回收站对象）**不在此列**（由回收站管理，非悬空）；见 docs/design/85-diagnostics.md §2.3。 */
export function listDanglingDeltas(db: Db, outlineDir: string): DanglingDeltaInfo[] {
  const q = queryDb(db);
  const rows = q
    .select()
    .from(deltaRecords)
    .where(isNull(deltaRecords.deleted_at))
    .orderBy(asc(deltaRecords.order))
    .all();
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
 // 实体目标端点状态：一次 IN 批量收集（避免逐行查询——relation.ts buildEndpointContext 同款先例）
  const entityIds = [
    ...new Set(
      rows
        .filter((r) => (ENTITY_TARGET_TYPES as readonly string[]).includes(r.target_type as string))
        .map((r) => r.target_id as string),
    ),
  ];
  const entityEndpoints = loadEntityEndpoints(db, entityIds);

  const out: DanglingDeltaInfo[] = [];
  for (const raw of rows) {
    const row = rowToDeltaRow(raw);
 // 触发节点：缺失 → 脏引用；软删 → 未级联
    const trigger = findOutlineNode(tree, row.node_id);
    if (trigger === undefined) {
      out.push({ id: row.id, nodeId: row.node_id, targetType: row.target_type, targetId: row.target_id, description: row.description, reason: "trigger_missing" });
      continue;
    }
    if (trigger.deleted === true) {
      out.push({ id: row.id, nodeId: row.node_id, targetType: row.target_type, targetId: row.target_id, description: row.description, reason: "trigger_deleted" });
      continue;
    }
 // 目标端点：实体查批量 Map / 大纲节点查树
    let targetState: "ok" | "missing" | "deleted";
    if ((ENTITY_TARGET_TYPES as readonly string[]).includes(row.target_type)) {
      const endpoint = entityEndpoints.get(row.target_id);
      targetState = endpoint === undefined ? "missing" : endpoint.deletedAt !== null ? "deleted" : "ok";
    } else {
      const node = findOutlineNode(tree, row.target_id);
      targetState = node === undefined ? "missing" : node.deleted === true ? "deleted" : "ok";
    }
    if (targetState !== "ok") {
      out.push({
        id: row.id,
        nodeId: row.node_id,
        targetType: row.target_type,
        targetId: row.target_id,
        description: row.description,
        reason: targetState === "missing" ? "target_missing" : "target_deleted",
      });
    }
  }
  return out;
}
