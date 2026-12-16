import {
  ENTITY_TYPES,
  compareCodeUnit,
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

export const DIAGNOSTICS_MAX_ENTITIES = 5000;

const severityRank = (severity: DiagnosticsSeverity): number => (severity === "error" ? 0 : 1);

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
      compareCodeUnit(a.entityId, b.entityId) ||
      compareCodeUnit(a.field, b.field),
  );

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
      compareCodeUnit(a.entityA.id, b.entityA.id) ||
      compareCodeUnit(a.entityB.id, b.entityB.id) ||
      compareCodeUnit(a.rule, b.rule),
  );

  const orphans = findOrphanElementsFrom(
    ctx,
    entities.filter((entity) => entity.type === "character"),
    relations,
    chapterIndex,
  );
  const unusedCharacters = orphans.unused_characters
    .map((item) => ({ ...item, severity: "warning" as const }))
    .sort((a, b) => compareCodeUnit(a.id, b.id));
  const unresolvedDeltas = orphans.unresolved_deltas
    .map((item) => ({ ...item, severity: "warning" as const }))
    .sort((a, b) => compareCodeUnit(a.id, b.id));
  const danglingRelations = orphans.dangling_relations
    .map((item) => ({ ...item, severity: "error" as const }))
    .sort((a, b) => compareCodeUnit(a.id, b.id));
  const inconsistentSoftDeletes = orphans.inconsistent_soft_deletes
    .map((item) => ({ ...item, severity: "error" as const }))
    .sort((a, b) => compareCodeUnit(a.recordId, b.recordId));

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
    .sort((a, b) => compareCodeUnit(a.id, b.id));
  const overdue = health.overdue
    .map((id) => ({ id, name: nameOfHook(id), severity: "warning" as const }))
    .sort((a, b) => compareCodeUnit(a.id, b.id));
  const blockedChains = health.blocked_chains
    .map((item) => ({
      hookId: item.hookId,
      hookName: nameOfHook(item.hookId),
      blockedBy: item.blockedBy
        .map((id) => ({ id, name: nameOfHook(id) }))
        .sort((a, b) => compareCodeUnit(a.id, b.id)),
      severity: "warning" as const,
    }))
    .sort((a, b) => compareCodeUnit(a.hookId, b.hookId));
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
        a.expectedResolveChapterNumber - b.expectedResolveChapterNumber || compareCodeUnit(a.id, b.id),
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
