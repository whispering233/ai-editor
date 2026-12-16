import {
  listDanglingDeltas,
  listDanglingRelations,
  listDeltasByTarget,
  listEntityRows,
  listRelations,
} from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import { compareCodeUnit, type EntityRow, type RelationRecord } from "@whispering233/ai-editor-shared";
import { buildChapterIndex, throwIfAborted } from "./utils.js";
import type { FindOrphanElementsArgs } from "../schemas/index.js";

export interface UnusedCharacter {
  id: string;
  name: string;
  lastActiveChapter: number | null;
  description: string;
}

export interface UnresolvedDelta {
  id: string;
  nodeId: string;
  targetType: string;
  targetId: string;
  description: string;
  reason: string;
}

export interface DanglingRelation {
  id: string;
  sourceId: string;
  targetId: string;
  relationType: string;
  reason: string;
}

export interface InconsistentSoftDelete {
  kind: "relation" | "delta";
  recordId: string;
  nodeId: string | null;
  endpointId: string | null;
  description: string;
}

export interface OrphanElementsResult {
  unused_characters: UnusedCharacter[];
  unresolved_deltas: UnresolvedDelta[];
  dangling_relations: DanglingRelation[];
  inconsistent_soft_deletes: InconsistentSoftDelete[];
}

function activityOf(
  ctx: ToolContext,
  chapterIndex: ReturnType<typeof buildChapterIndex>,
  characterId: string,
  appearsIn: Map<string, string[]>,
): { active: boolean; lastChapter: number | null } {
  const activeNodeIds = new Set<string>();
  for (const nodeId of appearsIn.get(characterId) ?? []) activeNodeIds.add(nodeId);
  for (const delta of listDeltasByTarget(ctx.db, characterId, ctx.outlineDir)) activeNodeIds.add(delta.nodeId);
  if (activeNodeIds.size === 0) return { active: false, lastChapter: null };

  let last: number | null = null;
  for (const nodeId of activeNodeIds) {
    const chapter = chapterIndex.chapterOf(nodeId);
    if (chapter !== null) {
      last = last === null ? chapter : Math.max(last, chapter);
    }
  }
  return { active: true, lastChapter: last };
}

function collectUnusedCharacters(
  ctx: ToolContext,
  characters: readonly EntityRow[],
  relations: readonly RelationRecord[],
  chapterIndex: ReturnType<typeof buildChapterIndex>,
  signal?: AbortSignal,
): UnusedCharacter[] {
  const appearsIn = new Map<string, string[]>();
  for (const r of relations) {
    if (r.sourceType !== "character" || r.relationType !== "appears_in") continue;
    const list = appearsIn.get(r.sourceId) ?? [];
    list.push(r.targetId);
    appearsIn.set(r.sourceId, list);
  }
  const latestChapter = chapterIndex.currentChapter;

  const out: UnusedCharacter[] = [];
  for (const c of characters) {
    throwIfAborted(signal);
    const { active, lastChapter } = activityOf(ctx, chapterIndex, c.id, appearsIn);
    if (!active) {
      out.push({ id: c.id, name: c.name, lastActiveChapter: null, description: "从未出场（无 appears_in 关系且无属性变更记录）" });
      continue;
    }
    if (lastChapter !== null && latestChapter !== null && lastChapter < latestChapter) {
      out.push({
        id: c.id,
        name: c.name,
        lastActiveChapter: lastChapter,
        description: `最后活跃于第 ${lastChapter} 章（当前最新第 ${latestChapter} 章），已 ${latestChapter - lastChapter} 章未出场`,
      });
    }
  }
  out.sort((a, b) => compareCodeUnit(a.id, b.id));
  return out;
}

export function findOrphanElementsFrom(
  ctx: ToolContext,
  characters: readonly EntityRow[],
  relations: readonly RelationRecord[],
  chapterIndex: ReturnType<typeof buildChapterIndex>,
  signal?: AbortSignal,
): OrphanElementsResult {
  const unusedCharacters = collectUnusedCharacters(ctx, characters, relations, chapterIndex, signal);

  const danglingDeltas = listDanglingDeltas(ctx.db, ctx.outlineDir);
  const danglingRelations = listDanglingRelations(ctx.db, ctx.outlineDir);
  throwIfAborted(signal);

  const unresolvedDeltas: UnresolvedDelta[] = [];
  const danglingRelationList: DanglingRelation[] = [];
  const inconsistentSoftDeletes: InconsistentSoftDelete[] = [];

  for (const d of danglingDeltas) {
    throwIfAborted(signal);
    if (d.reason === "trigger_deleted") {
      inconsistentSoftDeletes.push({
        kind: "delta",
        recordId: d.id,
        nodeId: d.nodeId,
        endpointId: null,
        description: `Delta「${d.description}」的触发节点 ${d.nodeId} 已软删，但本记录未级联软删（跨存储不一致）`,
      });
    } else {
      unresolvedDeltas.push({
        id: d.id,
        nodeId: d.nodeId,
        targetType: d.targetType,
        targetId: d.targetId,
        description: d.description,
        reason: d.reason,
      });
    }
  }

  for (const r of danglingRelations) {
    throwIfAborted(signal);
    if (r.reason === "source_missing" || r.reason === "target_missing") {
      danglingRelationList.push({ id: r.id, sourceId: r.sourceId, targetId: r.targetId, relationType: r.relationType, reason: r.reason });
    } else {
      const endpointId = r.reason === "source_deleted" ? r.sourceId : r.targetId;
      inconsistentSoftDeletes.push({
        kind: "relation",
        recordId: r.id,
        nodeId: null,
        endpointId,
        description: `关系 ${r.sourceId} → ${r.targetId}（${r.relationType}）指向已软删端点 ${endpointId}，但本记录未级联软删（跨存储不一致）`,
      });
    }
  }
  inconsistentSoftDeletes.sort((a, b) =>
    a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0,
  );

  return {
    unused_characters: unusedCharacters,
    unresolved_deltas: unresolvedDeltas,
    dangling_relations: danglingRelationList,
    inconsistent_soft_deletes: inconsistentSoftDeletes,
  };
}

export function runFindOrphanElements(
  ctx: ToolContext,
  _args: FindOrphanElementsArgs,
  signal?: AbortSignal,
): OrphanElementsResult {
  const characters = listEntityRows(ctx.db, ["character"]);
  const relations = listRelations(ctx.db, {}, 1, ctx.outlineDir).relations;
  const chapterIndex = buildChapterIndex(ctx);
  return findOrphanElementsFrom(ctx, characters, relations, chapterIndex, signal);
}
