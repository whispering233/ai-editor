import type { DictionaryEntityType, EntityDirectoryItem, EntityRow, EntitySummary, EntityType, HookStatus, OutlineFileTree, RelationRow } from "@whispering233/ai-editor-shared";
import { CHARACTER_PRIORITIES, DEFAULT_ENTITY_LIST_LIMIT, ENTITY_TYPES, MAX_ENTITY_LIST_LIMIT, generateEntityId, normalizeSourceUrl, panelTopLevelNames } from "@whispering233/ai-editor-shared";
import { and, asc, count, desc, eq, inArray, isNull, like, or, sql, type SQLWrapper } from "drizzle-orm";
import { nowIso } from "../storage/atomic.js";
import { findOutlineNode, readOutlineFile } from "../storage/outline.js";
import { withTransaction, type Db } from "../connection.js";
import { deltaRecords, entities, relationRecords } from "../tables.js";
import { queryDb } from "../query-db.js";
import { parseJsonObjectColumn } from "./json-columns.js";
import { deriveChapterOrderFromTree } from "./outline-ops.js";
import { getDocumentTexts } from "./document.js";
import {
  createRelation,
  deleteRelation,
  listSettingHierarchyEdges,
  RelationError,
  rowToRelationRow,
  wouldCreateSettingCycle,
} from "./relation.js";

export interface EntityListQuery {
  type?: EntityType;
  q?: string;
  filters?: { tags?: string[]; status?: string; url?: string };
  offset?: number;
  limit?: number;
  sort?: "name" | "created_at" | "updated_at" | "priority";
  order?: "asc" | "desc";
  parentId?: string;
}

export interface EntityListResult {
  items: EntitySummary[];
  total: number;
}

function toSummary(row: EntityRow, contentText?: string): EntitySummary {
  const data = row.data as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  switch (row.type) {
    case "character":
      if (data.role !== undefined) summary.role = data.role;
      if (typeof data.description === "string" && data.description !== "") {
        summary.description = data.description.slice(0, 100);
      }
      if (typeof data.motivation === "string" && data.motivation !== "") {
        summary.motivation = data.motivation.slice(0, 40);
      }
      if (Array.isArray(data.personality)) {
        summary.personality = (data.personality as unknown[])
          .filter((t): t is string => typeof t === "string" && t !== "")
          .slice(0, 2);
      }
      const panelGroups = panelTopLevelNames(data.ability_panel);
      if (panelGroups.length > 0) summary.ability_panel = panelGroups.slice(0, 2);
      break;
    case "setting":
      if (Array.isArray(data.tags)) {
        summary.tags = (data.tags as unknown[]).filter((t): t is string => typeof t === "string" && t !== "").slice(0, 3);
      }
      if (typeof data.description === "string" && data.description !== "") {
        summary.description = data.description.slice(0, 100);
      }
      break;
    case "location":
      if (data.type !== undefined) summary.type = data.type;
      if (typeof data.description === "string" && data.description !== "") {
        summary.description = data.description.slice(0, 100);
      }
      break;
    case "hook":
      if (data.status !== undefined) summary.status = data.status;
      if (data.payoff_timing !== undefined) summary.payoff_timing = data.payoff_timing;
      break;
    case "event":
      if (data.description !== undefined) summary.description = data.description;
      if (data.tags !== undefined) summary.tags = data.tags;
      break;
    case "reference":
      if (data.type !== undefined) summary.type = data.type;
      if (typeof data.url === "string" && data.url !== "") summary.url = data.url;
      if (contentText !== undefined && contentText !== "") summary.content = contentText.slice(0, 120);
      if (Array.isArray(data.tags)) {
        summary.tags = (data.tags as unknown[]).filter((t): t is string => typeof t === "string" && t !== "").slice(0, 3);
      }
      break;
  }
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    summary,
    ...(row.type === "setting" && row.sort_order !== null ? { sortOrder: row.sort_order } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function rowToEntityRow(row: Record<string, unknown>): EntityRow {
  return {
    id: row.id as string,
    type: row.type as EntityType,
    name: row.name as string,
    data: parseDataColumn(row.data),
    sort_order: (row.sort_order as number | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    deleted_at: (row.deleted_at as string | null) ?? null,
  };
}

export interface EntityNameEntryRow {
  id: string;
  type: EntityType;
  name: string;
  alias: string | null;
}

export function listEntityNames(db: Db, types: readonly EntityType[]): EntityNameEntryRow[] {
  if (types.length === 0) return [];
  const rows = queryDb(db)
    .select({ id: entities.id, type: entities.type, name: entities.name, data: entities.data })
    .from(entities)
    .where(and(isNull(entities.deleted_at), inArray(entities.type, [...types])))
    .all();
  return rows.map((row) => {
    const alias = parseDataColumn(row.data).alias;
    return {
      id: row.id,
      type: row.type as EntityType,
      name: row.name,
      alias: typeof alias === "string" && alias.trim() !== "" ? alias.trim() : null,
    };
  });
}

export function listEntityRows(db: Db, types: readonly EntityType[]): EntityRow[] {
  if (types.length === 0) return [];
// SAFETY: 无投影 select() 返回 entities 全列，widen 成列名映射的记录类型与 rowToEntityRow 的假设一致
  const rows = queryDb(db)
    .select()
    .from(entities)
    .where(and(isNull(entities.deleted_at), inArray(entities.type, [...types])))
    .orderBy(asc(entities.id))
    .all() as unknown as Array<Record<string, unknown>>;
  return rows.map(rowToEntityRow);
}

export function listEntityDirectory(db: Db, types: readonly DictionaryEntityType[]): EntityDirectoryItem[] {
  return listEntityRows(db, types).map((row) => {
    const alias = row.data.alias;
    return {
      ...toSummary(row),
      // SAFETY: types 已限定 DICTIONARY_ENTITY_TYPES 三类；SQL IN 过滤保证 row.type 落在其中
      type: row.type as DictionaryEntityType,
      ...(typeof alias === "string" && alias.trim() !== "" ? { alias: alias.trim() } : {}),
    };
  });
}

const parseDataColumn = (value: unknown): Record<string, unknown> =>
  parseJsonObjectColumn(value) ?? {};

function matchDataFilters(
  data: Record<string, unknown>,
  filters: { tags?: string[]; status?: string; url?: string },
): boolean {
  if (filters.status !== undefined && data.status !== filters.status) return false;
  if (filters.url !== undefined) {
    const wanted = normalizeSourceUrl(filters.url);
    if (wanted !== "" && normalizeSourceUrl(data.url) !== wanted) return false;
  }
  if (filters.tags !== undefined && filters.tags.length > 0) {
    const tags = data.tags;
    if (!Array.isArray(tags)) return false;
    for (const tag of filters.tags) {
      if (!tags.includes(tag)) return false;
    }
  }
  return true;
}

function collectSettingDescendants(db: Db, rootId: string): Set<string> {
  const childOf = new Map<string, string[]>();
  for (const e of listSettingHierarchyEdges(db)) {
    const kids = childOf.get(e.parentId) ?? [];
    kids.push(e.childId);
    childOf.set(e.parentId, kids);
  }
  const result = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const kid of childOf.get(id) ?? []) {
      if (result.has(kid)) continue;
      result.add(kid);
      stack.push(kid);
    }
  }
  return result;
}

export function listEntities(db: Db, query: EntityListQuery): EntityListResult {
  const summarize = (pageRows: Array<Record<string, unknown>>): EntitySummary[] => {
    const items = pageRows.map(rowToEntityRow);
    const texts = query.type === "reference" ? getDocumentTexts(db, "reference", items.map((r) => r.id)) : null;
    return items.map((item) => toSummary(item, texts?.get(item.id)));
  };
  const q = queryDb(db);
  const conds: SQLWrapper[] = [isNull(entities.deleted_at)];
  if (query.type !== undefined) {
    conds.push(eq(entities.type, query.type));
  }
  if (query.q !== undefined && query.q !== "") {
    conds.push(like(entities.name, `%${query.q}%`));
  }
  const whereExpr = and(...conds);
  const sortCol =
    query.sort === "name" ? entities.name : query.sort === "created_at" ? entities.created_at : entities.updated_at;
  const orderAsc = query.order === "asc";
  const priorityOrderBy =
    query.type === "character"
      ? [
          sql`CASE WHEN json_valid(${entities.data}) THEN (CASE json_extract(${entities.data}, '$.priority') ${sql.join(
            CHARACTER_PRIORITIES.map((key, rank) => sql`WHEN ${key} THEN ${rank}`),
            sql` `,
          )} ELSE ${CHARACTER_PRIORITIES.length} END) ELSE ${CHARACTER_PRIORITIES.length} END`,
          desc(entities.updated_at),
          asc(entities.id),
        ]
      : [desc(entities.updated_at), asc(entities.id)];
  const orderByExpr =
    query.type === "event" || query.type === "timepoint"
      ? [sql`${entities.sort_order} IS NULL`, asc(entities.sort_order), asc(entities.id)]
      : query.sort === "priority"
        ? priorityOrderBy
        : [orderAsc ? asc(sortCol) : desc(sortCol), asc(entities.id)];
  const offset = Math.max(0, Math.trunc(query.offset ?? 0));
  const limit = Math.min(MAX_ENTITY_LIST_LIMIT, Math.max(1, Math.trunc(query.limit ?? DEFAULT_ENTITY_LIST_LIMIT)));

  if (query.filters !== undefined || query.parentId !== undefined) {
// SAFETY: 无投影 select() 返回 entities/relation_records 全列，widen 成列名映射的记录类型与行映射器（rowToXxx）的假设一致
    const all = q.select().from(entities).where(whereExpr).orderBy(...orderByExpr).all() as unknown as Array<
      Record<string, unknown>
    >;
    const descendants = query.parentId !== undefined ? collectSettingDescendants(db, query.parentId) : null;
    const filtered = all.filter((r) => {
      const row = rowToEntityRow(r);
      if (query.filters !== undefined && !matchDataFilters(row.data, query.filters)) return false;
      if (descendants !== null && !descendants.has(row.id)) return false;
      return true;
    });
    return {
      items: summarize(filtered.slice(offset, offset + limit)),
      total: filtered.length,
    };
  }

  const total = (q.select({ c: count() }).from(entities).where(whereExpr).get() as { c: number }).c;
// SAFETY: 无投影 select() 返回 entities/relation_records 全列，widen 成列名映射的记录类型与行映射器（rowToXxx）的假设一致
  const rows = q
    .select()
    .from(entities)
    .where(whereExpr)
    .orderBy(...orderByExpr)
    .limit(limit)
    .offset(offset)
    .all() as unknown as Array<Record<string, unknown>>;

  return { items: summarize(rows), total };
}

export function getEntity(db: Db, id: string): EntityRow | null {
// SAFETY: 无投影 select() 返回 entities/relation_records 全列，widen 成列名映射的记录类型与行映射器（rowToXxx）的假设一致
  const row = queryDb(db)
    .select()
    .from(entities)
    .where(and(eq(entities.id, id), isNull(entities.deleted_at)))
    .get() as unknown as Record<string, unknown> | undefined;
  return row === undefined ? null : rowToEntityRow(row);
}

export interface ExpectedHookItem {
  id: string;
  name: string;
  status: HookStatus;
}

export function listExpectedHooks(db: Db, nodeId: string): ExpectedHookItem[] {
  const rows = queryDb(db)
    .select({ id: entities.id, name: entities.name, data: entities.data })
    .from(entities)
    .where(
      and(
        isNull(entities.deleted_at),
        eq(entities.type, "hook"),
        sql`CASE WHEN json_valid(${entities.data}) THEN json_extract(${entities.data}, '$.expected_resolve_node_id') END = ${nodeId}`,
      ),
    )
    .orderBy(asc(entities.name), asc(entities.id))
    .all();

  const items: ExpectedHookItem[] = [];
  for (const row of rows) {
    const status = parseDataColumn(row.data).status;
    if (status === "resolved" || status === "abandoned") continue;
    items.push({ id: row.id, name: row.name, status: status === "progressing" ? "progressing" : "planted" });
  }
  return items;
}

export function countDeltasForEntity(db: Db, id: string): number {
  return (
    queryDb(db)
      .select({ c: count() })
      .from(deltaRecords)
      .where(and(eq(deltaRecords.target_id, id), isNull(deltaRecords.deleted_at)))
      .get() as { c: number }
  ).c;
}

export interface WrittenUnresolvedHookItem {
  id: string;
  name: string;
  status: HookStatus;
  expectedResolveNodeId: string;
  expectedResolveChapterNumber: number;
  expectedResolveChapterTitle: string;
}

export function listHooksWrittenUnresolved(db: Db, outlineDir: string): WrittenUnresolvedHookItem[] {
  return listHooksWrittenUnresolvedFromTree(db, readOutlineFile(outlineDir));
}

export function listHooksWrittenUnresolvedFromTree(
  db: Db,
  tree: OutlineFileTree,
): WrittenUnresolvedHookItem[] {
  const expectedNodeId = (): ReturnType<typeof sql> =>
    sql`CASE WHEN json_valid(${entities.data}) THEN json_extract(${entities.data}, '$.expected_resolve_node_id') END`;
  const rows = queryDb(db)
    .select({ id: entities.id, name: entities.name, data: entities.data })
    .from(entities)
    .where(
      and(
        isNull(entities.deleted_at),
        eq(entities.type, "hook"),
        sql`COALESCE(CASE WHEN json_valid(${entities.data}) THEN json_extract(${entities.data}, '$.status') END, 'planted') IN ('planted', 'progressing')`,
        sql`${expectedNodeId()} IS NOT NULL AND ${expectedNodeId()} <> ''`,
        sql`EXISTS (SELECT 1 FROM document_records d WHERE d.owner_kind = 'chapter' AND d.owner_id = ${expectedNodeId()} AND trim(d.content_text, char(9) || char(10) || char(13) || ' ') <> '')`,
      ),
    )
    .orderBy(asc(entities.name), asc(entities.id))
    .all();

  const chapterNumbers = new Map(
    deriveChapterOrderFromTree(tree).map((entry) => [entry.chapterId, entry.chapterNumber]),
  );
  const items: WrittenUnresolvedHookItem[] = [];
  for (const row of rows) {
    const data = parseDataColumn(row.data);
    const nodeId = data.expected_resolve_node_id;
    if (typeof nodeId !== "string") continue;
    const chapterNumber = chapterNumbers.get(nodeId);
    if (chapterNumber === undefined) continue;
    items.push({
      id: row.id,
      name: row.name,
      status: data.status === "progressing" ? "progressing" : "planted",
      expectedResolveNodeId: nodeId,
      expectedResolveChapterNumber: chapterNumber,
      expectedResolveChapterTitle: findOutlineNode(tree, nodeId)?.title ?? "",
    });
  }
  items.sort(
    (a, b) =>
      a.expectedResolveChapterNumber - b.expectedResolveChapterNumber ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return items;
}

export function createEntity(
  db: Db,
  input: { type: EntityType; name: string; data?: Record<string, unknown> },
): EntityRow {
  if (!(ENTITY_TYPES as readonly string[]).includes(input.type)) {
    throw new Error(`createEntity: 非法实体类型 ${input.type}`);
  }
  const now = nowIso();
  const row: EntityRow = {
    id: generateEntityId(input.type),
    type: input.type,
    name: input.name,
    data: input.data ?? {},
    sort_order: null,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  queryDb(db)
    .insert(entities)
    .values({
      id: row.id,
      type: row.type,
      name: row.name,
      data: JSON.stringify(row.data),
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
    .run();
  return row;
}

export function updateEntity(
  db: Db,
  id: string,
  patch: { name?: string; data?: Record<string, unknown> },
): EntityRow | null {
  return withTransaction(db, () => {
    const existing = getEntity(db, id);
    if (existing === null) return null;
    const next: EntityRow = {
      ...existing,
      name: patch.name ?? existing.name,
      data: patch.data === undefined ? existing.data : { ...existing.data, ...patch.data },
      updated_at: nowIso(),
    };
    queryDb(db)
      .update(entities)
      .set({
        name: next.name,
        data: JSON.stringify(next.data),
        updated_at: next.updated_at,
      })
      .where(eq(entities.id, id))
      .run();
    return next;
  });
}

export function moveEvent(db: Db, id: string, order: number, updatedAt: string): { moved: true } | null {
  return withTransaction(db, () => {
    const q = queryDb(db);
 // 全部未软删 event，按 sort_order 升序（NULL 沉底）排成数组（id 作稳定次序）
// SAFETY: 无投影 select() 返回 entities/relation_records 全列，widen 成列名映射的记录类型与行映射器（rowToXxx）的假设一致
    const rows = q
      .select()
      .from(entities)
      .where(and(eq(entities.type, "event"), isNull(entities.deleted_at)))
      .orderBy(sql`${entities.sort_order} IS NULL`, asc(entities.sort_order), asc(entities.id))
      .all() as unknown as Array<Record<string, unknown>>;
    const idx = rows.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    const [moved] = rows.splice(idx, 1);
    const pos = Math.max(0, Math.min(Math.trunc(order), rows.length));
    rows.splice(pos, 0, moved);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as { id: string; updated_at: string };
      q.update(entities)
        .set({ sort_order: i, updated_at: row.id === id ? updatedAt : row.updated_at })
        .where(eq(entities.id, row.id))
        .run();
    }
    return { moved: true };
  });
}

export function listTimepoints(db: Db): EntityRow[] {
// SAFETY: 无投影 select() 返回 entities/relation_records 全列，widen 成列名映射的记录类型与行映射器（rowToXxx）的假设一致
  const rows = queryDb(db)
    .select()
    .from(entities)
    .where(and(eq(entities.type, "timepoint"), isNull(entities.deleted_at)))
    .orderBy(sql`${entities.sort_order} IS NULL`, asc(entities.sort_order), asc(entities.id))
    .all() as unknown as Array<Record<string, unknown>>;
  return rows.map((r) => rowToEntityRow(r));
}

export function moveTimepoint(db: Db, id: string, order: number, updatedAt: string): { moved: true } | null {
  return withTransaction(db, () => {
    const q = queryDb(db);
// SAFETY: 无投影 select() 返回 entities/relation_records 全列，widen 成列名映射的记录类型与行映射器（rowToXxx）的假设一致
    const rows = q
      .select()
      .from(entities)
      .where(and(eq(entities.type, "timepoint"), isNull(entities.deleted_at)))
      .orderBy(sql`${entities.sort_order} IS NULL`, asc(entities.sort_order), asc(entities.id))
      .all() as unknown as Array<Record<string, unknown>>;
    const idx = rows.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    const [moved] = rows.splice(idx, 1);
    const pos = Math.max(0, Math.min(Math.trunc(order), rows.length));
    rows.splice(pos, 0, moved);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as { id: string; updated_at: string };
      q.update(entities)
        .set({ sort_order: i, updated_at: row.id === id ? updatedAt : row.updated_at })
        .where(eq(entities.id, row.id))
        .run();
    }
    return { moved: true };
  });
}

export function moveSetting(
  db: Db,
  id: string,
  input: { parentId: string | null; order?: number },
  outlineDir: string,
): { moved: true } | null {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const row = getEntity(db, id);
    if (row === null) return null;
    const edges = listSettingHierarchyEdges(db);
    const parentOf = new Map(edges.map((e) => [e.childId, e.parentId]));
    const currentParent = parentOf.get(id) ?? null;
    const targetParent = input.parentId;
    if (targetParent !== null) {
      if (targetParent === id) {
        throw new RelationError("SETTING_CYCLE", "设定不能作为自己的上级");
      }
      if (wouldCreateSettingCycle(db, id, targetParent)) {
        throw new RelationError("SETTING_CYCLE", "设定层级不能成环（上级的祖先链包含该设定）");
      }
      if (getEntity(db, targetParent) === null) {
        throw new RelationError("ENDPOINT_NOT_FOUND", `上级设定不存在或已软删: ${targetParent}`);
      }
    }
    if (targetParent !== currentParent) {
      if (targetParent !== null) {
        createRelation(
          db,
          {
            sourceType: "setting",
            sourceId: id,
            targetType: "setting",
            targetId: targetParent,
            relationType: "belongs_to",
          },
          outlineDir,
        );
      }
      if (currentParent !== null) {
        const oldRows = q
          .select({ id: relationRecords.id })
          .from(relationRecords)
          .where(
            and(
              eq(relationRecords.source_type, "setting"),
              eq(relationRecords.source_id, id),
              eq(relationRecords.target_id, currentParent),
              eq(relationRecords.relation_type, "belongs_to"),
              eq(relationRecords.target_type, "setting"),
              isNull(relationRecords.deleted_at),
            ),
          )
          .all();
        for (const r of oldRows) {
          deleteRelation(db, r.id);
        }
      }
    }
    const edgesAfter = listSettingHierarchyEdges(db);
    const parentOfAfter = new Map(edgesAfter.map((e) => [e.childId, e.parentId]));
    let groupIds: string[];
    if (targetParent === null) {
      const all = q
        .select({ id: entities.id })
        .from(entities)
        .where(and(eq(entities.type, "setting"), isNull(entities.deleted_at)))
        .all();
      groupIds = all.map((r) => r.id).filter((gid) => !parentOfAfter.has(gid));
    } else {
      groupIds = edgesAfter.filter((e) => e.parentId === targetParent).map((e) => e.childId);
    }
    const rows = (
      q
        .select({ id: entities.id, name: entities.name, sort_order: entities.sort_order, updated_at: entities.updated_at })
        .from(entities)
        .where(inArray(entities.id, groupIds))
        .all()
    ).sort((a, b) => {
      const ao = a.sort_order === null ? 1 : 0;
      const bo = b.sort_order === null ? 1 : 0;
      if (ao !== bo) return ao - bo;
      const av = a.sort_order ?? 0;
      const bv = b.sort_order ?? 0;
      if (av !== bv) return av - bv;
      if (a.name !== b.name) return a.name < b.name ? -1 : 1;
      return a.id < b.id ? -1 : 1;
    });
    const idx = rows.findIndex((r) => r.id === id);
    const moved = idx >= 0 ? rows.splice(idx, 1)[0] : { id, name: "", sort_order: null, updated_at: row.updated_at };
    const pos = input.order === undefined
      ? rows.length
      : Math.max(0, Math.min(Math.trunc(input.order), rows.length));
    rows.splice(pos, 0, moved);
    const now = nowIso();
    for (let i = 0; i < rows.length; i++) {
      q.update(entities)
        .set({ sort_order: i, updated_at: rows[i].id === id ? now : rows[i].updated_at })
        .where(eq(entities.id, rows[i].id))
        .run();
    }
    return { moved: true };
  });
}

export function eventOccursAt(db: Db, eventId: string): RelationRow | null {
// SAFETY: 无投影 select() 返回 entities/relation_records 全列，widen 成列名映射的记录类型与行映射器（rowToXxx）的假设一致
  const row = queryDb(db)
    .select()
    .from(relationRecords)
    .where(
      and(
        eq(relationRecords.target_type, "event"),
        eq(relationRecords.target_id, eventId),
        eq(relationRecords.relation_type, "occurs_at"),
        isNull(relationRecords.deleted_at),
        eq(relationRecords.source_type, "timepoint"),
        sql`EXISTS (SELECT 1 FROM entities e WHERE e.id = ${relationRecords.source_id} AND e.deleted_at IS NULL)`,
      ),
    )
    .get() as unknown as Record<string, unknown> | undefined;
  return row === undefined ? null : rowToRelationRow(row);
}

export function assertEventSingleOccursAt(db: Db, eventId: string): void {
  const mounted = eventOccursAt(db, eventId);
  if (mounted !== null) {
    throw new RelationError(
      "EVENT_ALREADY_MOUNTED",
      `事件已挂载时间点 ${mounted.source_id}，重复挂载拒绝（occurs_at 1:n 约束，G2）`,
    );
  }
}

export function reorderTimepoints(db: Db, orderedIds: string[], nowIsoTimestamp: string): number {
  return withTransaction(db, () => {
    const rows = listTimepoints(db);
    const currentIds = new Set(rows.map((r) => r.id));
    const orderedSet = new Set(orderedIds);
    const missing = rows.map((r) => r.id).filter((id) => !orderedSet.has(id));
    const extra = orderedIds.filter((id) => !currentIds.has(id));
    if (orderedSet.size !== orderedIds.length || missing.length > 0 || extra.length > 0) {
      const dup = orderedSet.size !== orderedIds.length ? "（含重复）" : "";
      const brief = (ids: string[]): string =>
        ids.length === 0 ? "" : `（${ids.slice(0, 5).join(", ")}${ids.length > 5 ? "…" : ""}）`;
      throw new Error(
        `时间点集合与当前时间轴不一致${dup}: 缺失 ${missing.length} 个${brief(missing)}、多余 ${extra.length} 个${brief(extra)}`,
      );
    }
    const q = queryDb(db);
    for (let i = 0; i < orderedIds.length; i++) {
      q.update(entities)
        .set({ sort_order: i, updated_at: nowIsoTimestamp })
        .where(eq(entities.id, orderedIds[i]))
        .run();
    }
    return orderedIds.length;
  });
}

export function softDeleteEntity(db: Db, id: string, deletedAt: string): { relations: number; deltas: number } | null {
  return withTransaction(db, () => {
    const q = queryDb(db);
    const exists = q.select({ id: entities.id }).from(entities).where(and(eq(entities.id, id), isNull(entities.deleted_at))).get();
    if (exists === undefined) return null;
    const rel = q
      .update(relationRecords)
      .set({ deleted_at: deletedAt })
      .where(
        and(
          isNull(relationRecords.deleted_at),
          or(eq(relationRecords.source_id, id), eq(relationRecords.target_id, id)),
        ),
      )
      .run();
    const delta = q
      .update(deltaRecords)
      .set({ deleted_at: deletedAt })
      .where(and(isNull(deltaRecords.deleted_at), eq(deltaRecords.target_id, id)))
      .run();
    q.update(entities)
      .set({ deleted_at: deletedAt, updated_at: deletedAt })
      .where(and(eq(entities.id, id), isNull(entities.deleted_at)))
      .run();
    return { relations: rel.changes, deltas: delta.changes };
  });
}

export interface EntitySummaryStats {
  type: EntityType;
  total: number;
  byRole?: Record<string, number>;
  byStatus?: Record<string, number>;
  byTags?: Record<string, number>;
  byType?: Record<string, number>;
  byPayoffTiming?: Record<string, number>;
  topAbilities?: { ability: string; count: number }[];
}

function countTags(values: unknown[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) {
    if (Array.isArray(v)) {
      for (const t of v) {
        if (typeof t === "string" && t !== "") {
          out[t] = (out[t] ?? 0) + 1;
        }
      }
    }
  }
  return out;
}

function countBy(values: unknown[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) {
    if (typeof v === "string" && v !== "") {
      out[v] = (out[v] ?? 0) + 1;
    }
  }
  return out;
}

function topAbilityPanelCounts(
  rows: Array<Record<string, unknown>>,
  limit: number,
): { ability: string; count: number }[] {
  const freq = new Map<string, number>();
  for (const row of rows) {
    for (const group of panelTopLevelNames(parseDataColumn(row.data).ability_panel)) {
      freq.set(group, (freq.get(group) ?? 0) + 1);
    }
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([ability, count]) => ({ ability, count }));
}

export function getEntitySummaryStats(db: Db, type: EntityType): EntitySummaryStats {
// SAFETY: 无投影 select() 返回 entities/relation_records 全列，widen 成列名映射的记录类型与行映射器（rowToXxx）的假设一致
  const rows = queryDb(db)
    .select({ data: entities.data })
    .from(entities)
    .where(and(eq(entities.type, type), isNull(entities.deleted_at)))
    .all() as unknown as Array<Record<string, unknown>>;

  const result: EntitySummaryStats = { type, total: rows.length };
  const dataOf = (r: Record<string, unknown>): Record<string, unknown> => parseDataColumn(r.data);
  switch (type) {
    case "character":
      result.byRole = countBy(rows.map((r) => dataOf(r).role));
      result.topAbilities = topAbilityPanelCounts(rows, 10);
      break;
    case "setting":
      result.byTags = countTags(rows.map((r) => dataOf(r).tags));
      break;
    case "location":
      result.byType = countBy(rows.map((r) => dataOf(r).type));
      break;
    case "hook":
      result.byStatus = countBy(rows.map((r) => dataOf(r).status));
      result.byPayoffTiming = countBy(rows.map((r) => dataOf(r).payoff_timing));
      break;
  }
  return result;
}
