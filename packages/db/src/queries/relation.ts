import { findOutlineNode, readOutlineFile } from "../storage/outline.js";
import { assertEventSingleOccursAt, getEntity } from "./entity.js";
import type { Db } from "../connection.js";
import type { OutlineFileNode, OutlineFileTree, RelationQueryResult, RelationRecord, RelationRow } from "@whispering233/ai-editor-shared";
import { generateId, relationTypeSyntaxError } from "@whispering233/ai-editor-shared";
import { and, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { entities, relationRecords } from "../tables.js";
import { nowIso } from "../storage/atomic.js";
import { queryDb } from "../query-db.js";
import { parseJsonObjectColumn } from "./json-columns.js";
import { loadEntityEndpoints, type EntityEndpointState } from "./entity-endpoints.js";

export type RelationErrorCode =
  | "RELATION_EXISTS"
  | "ENDPOINT_NOT_FOUND"
  | "INVALID_RELATION_TYPE"
  | "EVENT_ALREADY_MOUNTED"
  | "SETTING_CYCLE";

export class RelationError extends Error {
  readonly code: RelationErrorCode;
  constructor(code: RelationErrorCode, message: string) {
    super(message);
    this.name = "RelationError";
    this.code = code;
  }
}

export interface RelationQuery {
  sourceType?: string;
  sourceId?: string;
  targetType?: string;
  targetId?: string;
  relationType?: string;
}

export const OUTLINE_ENDPOINT_TYPE = "outline_node";

export interface SettingHierarchyEdge {
  childId: string;
  parentId: string;
}

const ENTITY_ENDPOINT_TYPES = ["character", "setting", "location", "hook", "event", "timepoint"] as const;

function buildEndpointContext(
  db: Db,
  outlineDir: string,
  endpointIds: ReadonlySet<string>,
): { softDeleted: Set<string>; names: Map<string, string> } {
  const softDeleted = new Set<string>();
  const names = new Map<string, string>();
  const entityIds = [...endpointIds].filter((id) => id !== "root");
  for (const [id, endpoint] of loadEntityEndpoints(db, entityIds)) {
    names.set(id, endpoint.name);
    if (endpoint.deletedAt !== null) softDeleted.add(id);
  }
  if (endpointIds.size > 0) {
    const tree = readOutlineFile(outlineDir);
    const visit = (node: OutlineFileNode): void => {
      if (endpointIds.has(node.id)) {
        names.set(node.id, node.title);
        if (node.deleted === true) softDeleted.add(node.id);
      }
      const kids = (node as { children?: OutlineFileNode[] }).children;
      if (kids !== undefined) {
        for (const k of kids) visit(k);
      }
    };
    for (const child of tree.children) visit(child);
  }
  return { softDeleted, names };
}

export function rowToRelationRow(row: Record<string, unknown>): RelationRow {
  return {
    id: row.id as string,
    source_type: row.source_type as string,
    source_id: row.source_id as string,
    target_type: row.target_type as string,
    target_id: row.target_id as string,
    relation_type: row.relation_type as string,
    metadata: parseMetadata(row.metadata),
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    deleted_at: (row.deleted_at as string | null) ?? null,
  };
}

const parseMetadata = (value: unknown): Record<string, unknown> | null =>
  parseJsonObjectColumn(value);

export function listRelations(
  db: Db,
  query: RelationQuery,
  depth: 1 | 2 | 3,
  outlineDir: string,
): RelationQueryResult {
  const relationRows = queryRelationRows(db, query, true);
  const graphRows = depth >= 2 ? queryRelationRows(db, query, false) : [];

  const endpointIds = new Set<string>();
  for (const r of relationRows) {
    endpointIds.add(r.source_id);
    endpointIds.add(r.target_id);
  }
  const ctx = buildEndpointContext(db, outlineDir, endpointIds);
  const visible = relationRows.filter(
    (r) => !ctx.softDeleted.has(r.source_id) && !ctx.softDeleted.has(r.target_id),
  );

  const records: RelationRecord[] = visible.map((r) => ({
    id: r.id,
    sourceType: r.source_type,
    sourceId: r.source_id,
    ...(ctx.names.has(r.source_id) ? { sourceName: ctx.names.get(r.source_id) } : {}),
    targetType: r.target_type,
    targetId: r.target_id,
    ...(ctx.names.has(r.target_id) ? { targetName: ctx.names.get(r.target_id) } : {}),
    relationType: r.relation_type,
    ...(r.metadata !== null ? { metadata: r.metadata } : {}),
    createdAt: r.created_at,
  }));

  if (depth === 1) {
    return { relations: records };
  }
  const graphEndpointIds = new Set<string>();
  for (const r of graphRows) {
    graphEndpointIds.add(r.source_id);
    graphEndpointIds.add(r.target_id);
  }
  const graphCtx = buildEndpointContext(db, outlineDir, graphEndpointIds);
  const graph = graphRows.filter(
    (r) => !graphCtx.softDeleted.has(r.source_id) && !graphCtx.softDeleted.has(r.target_id),
  );
  return { relations: records, paths: collectPaths(graph, graphCtx.names, query, depth) };
}

function queryRelationRows(db: Db, query: RelationQuery, includeSourceTarget: boolean): RelationRow[] {
  const conditions = [isNull(relationRecords.deleted_at)];
  if (query.sourceType !== undefined) conditions.push(eq(relationRecords.source_type, query.sourceType));
  if (includeSourceTarget && query.sourceId !== undefined) conditions.push(eq(relationRecords.source_id, query.sourceId));
  if (query.targetType !== undefined) conditions.push(eq(relationRecords.target_type, query.targetType));
  if (includeSourceTarget && query.targetId !== undefined) conditions.push(eq(relationRecords.target_id, query.targetId));
  if (query.relationType !== undefined) conditions.push(eq(relationRecords.relation_type, query.relationType));
  // SAFETY: 无投影 select() 返回 relation_records 全部列，widen 成列名映射的记录类型与行映射器 rowToRelationRow 的假设一致
  const rows = queryDb(db)
    .select()
    .from(relationRecords)
    .where(and(...conditions))
    .orderBy(relationRecords.created_at)
    .all() as unknown as Array<Record<string, unknown>>;
  return rows.map(rowToRelationRow);
}

function collectPaths(
  visible: RelationRow[],
  names: Map<string, string>,
  query: RelationQuery,
  depth: 2 | 3,
): NonNullable<RelationQueryResult["paths"]> {
  const adj = new Map<string, Array<{ toId: string; toType: string; relationType: string }>>();
  for (const r of visible) {
    const list = adj.get(r.source_id) ?? [];
    list.push({ toId: r.target_id, toType: r.target_type, relationType: r.relation_type });
    adj.set(r.source_id, list);
  }
  const allIds = new Set<string>();
  for (const r of visible) {
    allIds.add(r.source_id);
    allIds.add(r.target_id);
  }
  const starts = query.sourceId !== undefined ? [query.sourceId] : [...allIds];

  const nameOf = (id: string): string => names.get(id) ?? id;
  const typeOf = new Map<string, string>();
  for (const r of visible) {
    typeOf.set(r.source_id, r.source_type);
    typeOf.set(r.target_id, r.target_type);
  }

  const paths: NonNullable<RelationQueryResult["paths"]> = [];
  for (const start of starts) {
    if (typeOf.get(start) === undefined) continue;
    type BfsItem = { nodeId: string; nodes: { type: string; id: string; name: string }[]; edges: { from: string; to: string; relationType: string }[] };
    const queue: BfsItem[] = [
      {
        nodeId: start,
        nodes: [{ type: typeOf.get(start)!, id: start, name: nameOf(start) }],
        edges: [],
      },
    ];
    for (let level = 1; level <= depth && queue.length > 0; level++) {
      const levelCount = queue.length;
      for (let i = 0; i < levelCount; i++) {
        const item = queue.shift()!;
        const outEdges = adj.get(item.nodeId) ?? [];
        for (const edge of outEdges) {
          if (item.nodes.some((n) => n.id === edge.toId)) continue;
          const path: BfsItem = {
            nodeId: edge.toId,
            nodes: [...item.nodes, { type: edge.toType, id: edge.toId, name: nameOf(edge.toId) }],
            edges: [...item.edges, { from: item.nodeId, to: edge.toId, relationType: edge.relationType }],
          };
          paths.push({ nodes: path.nodes, edges: path.edges });
          if (level < depth) queue.push(path);
        }
      }
    }
  }
  return paths;
}

export function getRelation(db: Db, id: string, outlineDir: string): RelationRow | null {
  // SAFETY: 无投影 select() 返回 relation_records 全部列，widen 成列名映射的记录类型与行映射器 rowToRelationRow 的假设一致
  const row = queryDb(db)
    .select()
    .from(relationRecords)
    .where(and(eq(relationRecords.id, id), isNull(relationRecords.deleted_at)))
    .get() as unknown as Record<string, unknown> | undefined;
  if (row === undefined) return null;
  const relation = rowToRelationRow(row);
  const ctx = buildEndpointContext(db, outlineDir, new Set([relation.source_id, relation.target_id]));
  if (ctx.softDeleted.has(relation.source_id) || ctx.softDeleted.has(relation.target_id)) {
    return null;
  }
  return relation;
}

export function createRelation(
  db: Db,
  input: {
    sourceType: string;
    sourceId: string;
    targetType: string;
    targetId: string;
    relationType: string;
    metadata?: Record<string, unknown>;
  },
  outlineDir: string,
): RelationRow {
  const relationTypeError = relationTypeSyntaxError(input.relationType);
  if (relationTypeError !== null) {
    throw new RelationError(
      "INVALID_RELATION_TYPE",
      `非法关系类型（${relationTypeError}）: ${input.relationType}`,
    );
  }
  assertEndpointExists(db, outlineDir, input.sourceType, input.sourceId);
  assertEndpointExists(db, outlineDir, input.targetType, input.targetId);
  const dup = queryDb(db)
    .select({ id: relationRecords.id })
    .from(relationRecords)
    .where(and(eq(relationRecords.source_id, input.sourceId), eq(relationRecords.target_id, input.targetId), eq(relationRecords.relation_type, input.relationType), isNull(relationRecords.deleted_at)))
    .get();
  if (dup !== undefined) {
    throw new RelationError("RELATION_EXISTS", `关系已存在: ${input.sourceId} → ${input.targetId} (${input.relationType})`);
  }

  if (
    input.sourceType === "timepoint" &&
    input.relationType === "occurs_at" &&
    input.targetType === "event"
  ) {
    assertEventSingleOccursAt(db, input.targetId);
  }
  if (
    input.relationType === "belongs_to" &&
    input.sourceType === "setting" &&
    input.targetType === "setting"
  ) {
    if (input.sourceId === input.targetId) {
      throw new RelationError("SETTING_CYCLE", "设定不能作为自己的上级");
    }
    if (wouldCreateSettingCycle(db, input.sourceId, input.targetId)) {
      throw new RelationError("SETTING_CYCLE", "设定层级不能成环（上级的祖先链包含该设定）");
    }
  }
  const now = nowIso();
  const row: RelationRow = {
    id: generateId("rel-"),
    source_type: input.sourceType,
    source_id: input.sourceId,
    target_type: input.targetType,
    target_id: input.targetId,
    relation_type: input.relationType,
    metadata: input.metadata ?? null,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  queryDb(db)
    .insert(relationRecords)
    .values({
      id: row.id,
      source_type: row.source_type,
      source_id: row.source_id,
      target_type: row.target_type,
      target_id: row.target_id,
      relation_type: row.relation_type,
      metadata: row.metadata === null ? null : JSON.stringify(row.metadata),
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .run();
  return row;
}

function assertEndpointExists(db: Db, outlineDir: string, type: string, id: string): void {
  if (id === "root") {
    throw new RelationError("ENDPOINT_NOT_FOUND", `端点不存在或已软删: ${type}/${id}`);
  }
  if ((ENTITY_ENDPOINT_TYPES as readonly string[]).includes(type)) {
    if (getEntity(db, id) === null) {
      throw new RelationError("ENDPOINT_NOT_FOUND", `端点不存在或已软删: ${type}/${id}`);
    }
    return;
  }
  if (type === OUTLINE_ENDPOINT_TYPE) {
    const tree = readOutlineFile(outlineDir);
    const node = findOutlineNode(tree, id);
    if (node === undefined || node.deleted === true) {
      throw new RelationError("ENDPOINT_NOT_FOUND", `端点不存在或已软删: ${type}/${id}`);
    }
    return;
  }
  throw new RelationError("ENDPOINT_NOT_FOUND", `非法端点类型: ${type}`);
}

export function listSettingHierarchyEdges(db: Db): SettingHierarchyEdge[] {
  const sourceEntities = alias(entities, "s");
  const targetEntities = alias(entities, "t");
  const rows = queryDb(db)
    .select({ childId: relationRecords.source_id, parentId: relationRecords.target_id })
    .from(relationRecords)
    .innerJoin(sourceEntities, and(eq(sourceEntities.id, relationRecords.source_id), isNull(sourceEntities.deleted_at)))
    .innerJoin(targetEntities, and(eq(targetEntities.id, relationRecords.target_id), isNull(targetEntities.deleted_at)))
    .where(
      and(
        eq(relationRecords.relation_type, "belongs_to"),
        eq(relationRecords.source_type, "setting"),
        eq(relationRecords.target_type, "setting"),
        isNull(relationRecords.deleted_at),
      ),
    )
    .all();
  return rows.map((r) => ({ childId: r.childId, parentId: r.parentId }));
}

export function wouldCreateSettingCycle(db: Db, childId: string, newParentId: string): boolean {
  if (childId === newParentId) return true;
  const parentOf = new Map<string, string>();
  for (const e of listSettingHierarchyEdges(db)) parentOf.set(e.childId, e.parentId);
  let cur: string | undefined = newParentId;
  const seen = new Set<string>();
  while (cur !== undefined && !seen.has(cur)) {
    if (cur === childId) return true;
    seen.add(cur);
    cur = parentOf.get(cur);
  }
  return false;
}

export function deleteRelation(db: Db, id: string): number {
  return queryDb(db).delete(relationRecords).where(eq(relationRecords.id, id)).run().changes;
}

export function updateRelationMetadata(
  db: Db,
  id: string,
  metadata: Record<string, unknown>,
  updatedAt: string,
): { id: string } | null {
  const result = queryDb(db)
    .update(relationRecords)
    .set({ metadata: JSON.stringify(metadata), updated_at: updatedAt })
    .where(and(eq(relationRecords.id, id), isNull(relationRecords.deleted_at)))
    .run();
  return result.changes === 0 ? null : { id };
}

export type DanglingRelationReason = "source_missing" | "target_missing" | "source_deleted" | "target_deleted";

export interface DanglingRelationInfo {
  id: string;
  sourceType: string;
  sourceId: string;
  targetType: string;
  targetId: string;
  relationType: string;
  reason: DanglingRelationReason;
}

function checkEndpointState(
  entityEndpoints: ReadonlyMap<string, EntityEndpointState>,
  tree: OutlineFileTree,
  type: string,
  id: string,
): "ok" | "missing" | "deleted" {
  if (id === "root") return "ok";
  if ((ENTITY_ENDPOINT_TYPES as readonly string[]).includes(type)) {
    const endpoint = entityEndpoints.get(id);
    return endpoint === undefined ? "missing" : endpoint.deletedAt !== null ? "deleted" : "ok";
  }
  if (type === OUTLINE_ENDPOINT_TYPE) {
    const node = findOutlineNode(tree, id);
    return node === undefined ? "missing" : node.deleted === true ? "deleted" : "ok";
  }
  return "missing";
}

export function listDanglingRelations(db: Db, outlineDir: string): DanglingRelationInfo[] {
  // SAFETY: 无投影 select() 返回 relation_records 全部列，widen 成列名映射的记录类型与行映射器 rowToRelationRow 的假设一致
  const rows = queryDb(db)
    .select()
    .from(relationRecords)
    .where(isNull(relationRecords.deleted_at))
    .orderBy(relationRecords.created_at)
    .all() as unknown as Array<Record<string, unknown>>;
  if (rows.length === 0) return [];

  const tree = readOutlineFile(outlineDir);
  const entityIds = new Set<string>();
  for (const raw of rows) {
    const r = rowToRelationRow(raw);
    if ((ENTITY_ENDPOINT_TYPES as readonly string[]).includes(r.source_type)) entityIds.add(r.source_id);
    if ((ENTITY_ENDPOINT_TYPES as readonly string[]).includes(r.target_type)) entityIds.add(r.target_id);
  }
  const entityEndpoints = loadEntityEndpoints(db, [...entityIds]);

  const out: DanglingRelationInfo[] = [];
  for (const raw of rows) {
    const r = rowToRelationRow(raw);
    const source = checkEndpointState(entityEndpoints, tree, r.source_type, r.source_id);
    if (source !== "ok") {
      out.push({
        id: r.id,
        sourceType: r.source_type,
        sourceId: r.source_id,
        targetType: r.target_type,
        targetId: r.target_id,
        relationType: r.relation_type,
        reason: source === "missing" ? "source_missing" : "source_deleted",
      });
    }
    const target = checkEndpointState(entityEndpoints, tree, r.target_type, r.target_id);
    if (target !== "ok") {
      out.push({
        id: r.id,
        sourceType: r.source_type,
        sourceId: r.source_id,
        targetType: r.target_type,
        targetId: r.target_id,
        relationType: r.relation_type,
        reason: target === "missing" ? "target_missing" : "target_deleted",
      });
    }
  }
  return out;
}
