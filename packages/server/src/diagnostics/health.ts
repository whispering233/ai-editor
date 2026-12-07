// 作品体检聚合层（确定性规则诊断，2026-12）
//
// 职责：**一次取数 → 交给 tools 的纯规则函数 → 映射成 API 形状**。
// - 实体全量读（`listEntityRows`，不走列表 200 条分页），超过硬上限截断并置 `truncated`；
// - 关系精树一次读，`buildChapterIndexFrom` / `listHooksWrittenUnresolvedFromTree` 复用同一棵树；
// - `scanned` / `truncated` 只在这里数，分析器不各自再读库、不各自计数；
// - 所有数组条目在这里补 `severity`（`entityIssues` / `relationConflicts` 来自分析器，
//   孤立四类按设计 §2.3 固定，伏笔四类按 §2.4 固定 warning）；
// - 排序一律码元比较（禁 `localeCompare`：Windows 与 CI 的 ICU 不同）。
//
// 语义见 `docs/design/85-diagnostics.md`；端点契约见 `docs/api/180-api-diagnostics.md`。

import {
  ENTITY_TYPES,
  type DiagnosticsHealthRes,
  type DiagnosticsSeverity,
  type EntityRow,
  type OutlineFileNode,
  type RelationRecord,
} from "@whispering233/ai-editor-shared";
import {
  listEntityRows,
  listHooksWrittenUnresolvedFromTree,
  listRelations,
  readOutlineFile,
} from "@whispering233/ai-editor-db";
import {
  analyzeEntityConsistencyFrom,
  analyzeHookHealthFrom,
  buildChapterIndexFrom,
  collectHooksFrom,
  detectConflictsFrom,
  findOrphanElementsFrom,
  type ToolContext,
} from "@whispering233/ai-editor-tools";
import type { ProjectContext } from "../project-context.js";

/** 实体扫描硬上限：只防失控（命中即 `truncated`，不是产品配额） */
export const DIAGNOSTICS_MAX_ENTITIES = 5000;

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 严重级排序：error 前，其余保持码元序 */
const severityRank = (severity: DiagnosticsSeverity): number => (severity === "error" ? 0 : 1);

/** 未软删章数（软删节点的子树整棵跳过，与大纲可见性口径一致） */
function countVisibleChapters(nodes: readonly OutlineFileNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.deleted === true) continue;
    if (node.type === "chapter") count += 1;
    const children = (node as { children?: readonly OutlineFileNode[] }).children;
    if (children !== undefined) count += countVisibleChapters(children);
  }
  return count;
}

function entityRef(entity: EntityRow): DiagnosticsHealthRes["groups"]["relationConflicts"][number]["entityA"] {
  return { id: entity.id, type: entity.type, name: entity.name };
}

/**
 * 计算当前书的体检结果（纯读；无缓存、不落库）。
 * `project` 必须是已打开的小说工作区（路由守卫保证）；本函数不写任何文件。
 */
export function buildDiagnosticsHealth(project: ProjectContext): DiagnosticsHealthRes {
  const tree = readOutlineFile(project.root);
  const allEntities = listEntityRows(project.db, ENTITY_TYPES);
  const truncated = allEntities.length > DIAGNOSTICS_MAX_ENTITIES;
  const entities = truncated ? allEntities.slice(0, DIAGNOSTICS_MAX_ENTITIES) : allEntities;
  const relations: RelationRecord[] = listRelations(project.db, {}, 1, project.root).relations;
  const chapterIndex = buildChapterIndexFrom(tree, project.config.current_position ?? null);
  const ctx: ToolContext = { db: project.db, outlineDir: project.root, projectId: project.config.id };
  const allEntityIds = new Set(allEntities.map((entity) => entity.id));
  const entityById = new Map(entities.map((entity) => [entity.id, entity]));
  const hookRows = entities.filter((entity) => entity.type === "hook");
  const hookNames = new Map(hookRows.map((entity) => [entity.id, entity.name]));

  // ---- 档案矛盾（单实体规则；parent_id 存在性用全量 id，避免截断造成假悬空） ----
  const entityIssues = entities.flatMap((row) =>
    analyzeEntityConsistencyFrom(row, tree, (id) => allEntityIds.has(id)).map((issue) => ({
      entityId: row.id,
      entityType: row.type,
      entityName: row.name,
      severity: issue.severity,
      field: issue.field,
      description: issue.description,
    })),
  );
  entityIssues.sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      byCodeUnit(a.entityId, b.entityId) ||
      byCodeUnit(a.field, b.field),
  );

  // ---- 关系矛盾（只保留两端都在扫描集合内的对；截断期间其余对不展示） ----
  const relationConflicts = detectConflictsFrom(entities, relations).conflicts.flatMap((conflict) => {
    const a = entityById.get(conflict.entity_a);
    const b = entityById.get(conflict.entity_b);
    if (a === undefined || b === undefined) return [];
    return [
      {
        rule: conflict.rule,
        severity: conflict.severity,
        entityA: entityRef(a),
        entityB: entityRef(b),
        field: "relations" as const,
        description: conflict.description,
      },
    ];
  });
  relationConflicts.sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      byCodeUnit(a.entityA.id, b.entityA.id) ||
      byCodeUnit(a.entityB.id, b.entityB.id) ||
      byCodeUnit(a.rule, b.rule),
  );

  // ---- 孤立与幽灵（角色集合已截断；delta / 悬空记录仍走 db 诊断层） ----
  const orphans = findOrphanElementsFrom(
    ctx,
    entities.filter((entity) => entity.type === "character"),
    relations,
    chapterIndex,
  );
  const unusedCharacters = orphans.unused_characters
    .map((item) => ({ ...item, severity: "warning" as const }))
    .sort((a, b) => byCodeUnit(a.id, b.id));
  const unresolvedDeltas = orphans.unresolved_deltas
    .map((item) => ({ ...item, severity: "warning" as const }))
    .sort((a, b) => byCodeUnit(a.id, b.id));
  const danglingRelations = orphans.dangling_relations
    .map((item) => ({ ...item, severity: "error" as const }))
    .sort((a, b) => byCodeUnit(a.id, b.id));
  const inconsistentSoftDeletes = orphans.inconsistent_soft_deletes
    .map((item) => ({ ...item, severity: "error" as const }))
    .sort((a, b) => byCodeUnit(a.recordId, b.recordId));

  // ---- 伏笔健康（hooks 只取扫描集合；关系全量；written 用同一棵树） ----
  const { hooks, hookStatuses } = collectHooksFrom(
    hookRows,
    relations.filter((relation) => relation.targetType === "hook"),
    relations.filter((relation) => relation.relationType === "depends_on"),
  );
  const written = listHooksWrittenUnresolvedFromTree(project.db, tree).map((hook) => ({
    id: hook.id,
    name: hook.name,
    status: hook.status,
    expected_resolve_node_id: hook.expectedResolveNodeId,
    expected_resolve_chapter_number: hook.expectedResolveChapterNumber,
    expected_resolve_chapter_title: hook.expectedResolveChapterTitle,
  }));
  const health = analyzeHookHealthFrom(chapterIndex, hooks, hookStatuses, written);
  const nameOfHook = (id: string): string => hookNames.get(id) ?? id;
  const stale = health.stale
    .map((id) => ({ id, name: nameOfHook(id), severity: "warning" as const }))
    .sort((a, b) => byCodeUnit(a.id, b.id));
  const overdue = health.overdue
    .map((id) => ({ id, name: nameOfHook(id), severity: "warning" as const }))
    .sort((a, b) => byCodeUnit(a.id, b.id));
  const blockedChains = health.blocked_chains
    .map((item) => ({
      hookId: item.hookId,
      hookName: nameOfHook(item.hookId),
      blockedBy: item.blockedBy
        .map((id) => ({ id, name: nameOfHook(id) }))
        .sort((a, b) => byCodeUnit(a.id, b.id)),
      severity: "warning" as const,
    }))
    .sort((a, b) => byCodeUnit(a.hookId, b.hookId));
  const writtenUnresolved = health.written_unresolved
    .map((item) => ({
      id: item.id,
      name: item.name,
      status: item.status,
      expectedResolveNodeId: item.expected_resolve_node_id,
      expectedResolveChapterNumber: item.expected_resolve_chapter_number,
      expectedResolveChapterTitle: item.expected_resolve_chapter_title,
      severity: "warning" as const,
    }))
    .sort(
      (a, b) =>
        a.expectedResolveChapterNumber - b.expectedResolveChapterNumber || byCodeUnit(a.id, b.id),
    );

  const rows: Array<{ severity: DiagnosticsSeverity }> = [
    ...entityIssues,
    ...relationConflicts,
    ...unusedCharacters,
    ...unresolvedDeltas,
    ...danglingRelations,
    ...inconsistentSoftDeletes,
    ...stale,
    ...overdue,
    ...blockedChains,
    ...writtenUnresolved,
  ];
  const error = rows.filter((row) => row.severity === "error").length;
  const warning = rows.length - error;

  return {
    generatedAt: new Date().toISOString(),
    scanned: {
      entities: entities.length,
      relations: relations.length,
      chapters: countVisibleChapters(tree.children),
      hooks: allEntities.filter((entity) => entity.type === "hook").length,
    },
    truncated,
    counts: { error, warning, total: rows.length },
    groups: {
      entityIssues,
      relationConflicts,
      orphans: { unusedCharacters, unresolvedDeltas, danglingRelations, inconsistentSoftDeletes },
      hookHealth: {
        currentChapter: health.current_chapter,
        activeCount: health.active_count,
        stale,
        overdue,
        blockedChains,
        writtenUnresolved,
      },
    },
  };
}
