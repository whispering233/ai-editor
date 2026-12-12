import { findOutlineNode, getEntity, listEntityRows, listHooksWrittenUnresolved, listRelations, readOutlineFile } from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import { DEFAULT_HALF_LIFE, PAYOFF_TIMING } from "@whispering233/ai-editor-shared";
import type { EntityRow, HookStatus, OutlineFileNode, RelationRecord } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import {
  buildChapterIndex,
  outlineNodeName,
  throwIfAborted,
  type ChapterIndex,
} from "./utils.js";
import type {
  AnalyzeHookHealthArgs,
  DetectHookConflictsArgs,
  FindHookOpportunitiesArgs,
  SuggestHookPayoffArgs,
  TraceHookLifecycleArgs,
} from "../schemas/index.js";

export interface HookRecord {
  entity: EntityRow;
  plants: RelationRecord[];
  advances: RelationRecord[];
  resolves: RelationRecord[];
  dependsOn: RelationRecord[];
  dependedOnBy: RelationRecord[];
}

export function collectHooksFrom(
  hookRows: readonly EntityRow[],
  hookTargetRelations: readonly RelationRecord[],
  dependsRelations: readonly RelationRecord[],
  signal?: AbortSignal,
): { hooks: Map<string, HookRecord>; hookStatuses: Map<string, string> } {
  const hooks = new Map<string, HookRecord>();
  const hookStatuses = new Map<string, string>();
  for (const entity of hookRows) {
    throwIfAborted(signal);
    hooks.set(entity.id, { entity, plants: [], advances: [], resolves: [], dependsOn: [], dependedOnBy: [] });
    const status = entity.data.status;
    hookStatuses.set(entity.id, typeof status === "string" && status !== "" ? status : "planted");
  }
  for (const r of hookTargetRelations) {
    const rec = hooks.get(r.targetId);
    if (rec === undefined) continue;
    if (r.relationType === "plants") rec.plants.push(r);
    else if (r.relationType === "advances") rec.advances.push(r);
    else if (r.relationType === "resolves") rec.resolves.push(r);
  }
  for (const r of dependsRelations) {
    const source = hooks.get(r.sourceId);
    const target = hooks.get(r.targetId);
    if (source !== undefined) source.dependsOn.push(r);
    if (target !== undefined) target.dependedOnBy.push(r);
  }
  return { hooks, hookStatuses };
}

function collectHooks(ctx: ToolContext, signal?: AbortSignal): { hooks: Map<string, HookRecord>; hookStatuses: Map<string, string> } {
  const hookRows = listEntityRows(ctx.db, ["hook"]);
  const hookTargetRelations = listRelations(ctx.db, { targetType: "hook" }, 1, ctx.outlineDir).relations;
  const dependsRelations = listRelations(ctx.db, { relationType: "depends_on" }, 1, ctx.outlineDir).relations;
  return collectHooksFrom(hookRows, hookTargetRelations, dependsRelations, signal);
}

export interface HookHealth {
  age: number | null;
  dormancy: number | null;
  stale: boolean | null;
  overdue: boolean | null;
  ready_to_resolve: boolean | null;
  blocked: boolean;
  blocked_by: string[];
  half_life: number;
}

export function resolveHalfLife(data: Record<string, unknown>): number {
  if (typeof data.half_life === "number" && Number.isFinite(data.half_life) && data.half_life > 0) {
    const truncated = Math.trunc(data.half_life);
    if (truncated > 0) return truncated;
  }
  const timing = data.payoff_timing;
  if (typeof timing === "string" && (PAYOFF_TIMING as readonly string[]).includes(timing)) {
    return DEFAULT_HALF_LIFE[timing as (typeof PAYOFF_TIMING)[number]];
  }
  return DEFAULT_HALF_LIFE.slow_burn;
}

function chapterNumbersOf(chapterIndex: ChapterIndex, relations: readonly RelationRecord[]): number[] {
  const out: number[] = [];
  for (const r of relations) {
    const chapter = chapterIndex.chapterOf(r.sourceId);
    if (chapter !== null) out.push(chapter);
  }
  return out;
}

export function computeHookHealth(
  chapterIndex: ChapterIndex,
  rec: HookRecord,
  hookStatuses: ReadonlyMap<string, string>,
): HookHealth {
  const halfLife = resolveHalfLife(rec.entity.data);
  const current = chapterIndex.currentChapter;

  const plantChapters = chapterNumbersOf(chapterIndex, rec.plants);
  const plantChapter = plantChapters.length > 0 ? Math.min(...plantChapters) : null;
  const advanceChapters = chapterNumbersOf(chapterIndex, rec.advances);
  const lastActiveChapter = advanceChapters.length > 0 ? Math.max(...advanceChapters) : plantChapter;

  const age = current !== null && plantChapter !== null ? current - plantChapter : null;
  const dormancy = current !== null && lastActiveChapter !== null ? current - lastActiveChapter : null;
  const stale = dormancy !== null ? dormancy > halfLife : null;
  const overdue = age !== null ? age > halfLife * 2 : null;

  let readyToResolve: boolean | null = null;
  const expectedNodeId = rec.entity.data.expected_resolve_node_id;
  if (typeof expectedNodeId === "string" && expectedNodeId !== "") {
    const resolveChapter = chapterIndex.chapterOf(expectedNodeId);
    if (resolveChapter !== null && current !== null) {
      readyToResolve = current >= resolveChapter;
    }
  }

  const blockedBy: string[] = [];
  for (const r of rec.dependsOn) {
    const status = hookStatuses.get(r.targetId);
    if (status !== undefined && status !== "resolved") blockedBy.push(r.targetId);
  }

  return {
    age,
    dormancy,
    stale,
    overdue,
    ready_to_resolve: readyToResolve,
    blocked: blockedBy.length > 0,
    blocked_by: blockedBy,
    half_life: halfLife,
  };
}

export interface WrittenUnresolvedHook {
  id: string;
  name: string;
  status: HookStatus;
  expected_resolve_node_id: string;
  expected_resolve_chapter_number: number;
  expected_resolve_chapter_title: string;
}

export interface HookHealthOverview {
  current_chapter: number | null;
  active_count: number;
  stale: string[];
  overdue: string[];
  written_unresolved: WrittenUnresolvedHook[];
  blocked_chains: { hookId: string; blockedBy: string[] }[];
  warnings: string[];
}

function isActive(hookStatuses: ReadonlyMap<string, string>, hookId: string): boolean {
  const status = hookStatuses.get(hookId) ?? "planted";
  return status === "planted" || status === "progressing";
}

export function analyzeHookHealthFrom(
  chapterIndex: ChapterIndex,
  hooks: ReadonlyMap<string, HookRecord>,
  hookStatuses: ReadonlyMap<string, string>,
  writtenUnresolved: readonly WrittenUnresolvedHook[],
  signal?: AbortSignal,
): HookHealthOverview {
  const overview: HookHealthOverview = {
    current_chapter: chapterIndex.currentChapter,
    active_count: 0,
    stale: [],
    overdue: [],
    written_unresolved: [...writtenUnresolved],
    blocked_chains: [],
    warnings: [],
  };
  for (const [hookId, rec] of hooks) {
    throwIfAborted(signal);
    if (!isActive(hookStatuses, hookId)) continue;
    overview.active_count += 1;
    const health = computeHookHealth(chapterIndex, rec, hookStatuses);
    const name = rec.entity.name;
    if (health.stale === true) {
      overview.stale.push(hookId);
      overview.warnings.push(`「${name}」已 ${health.dormancy} 章未推进，半衰期 ${health.half_life}（stale）`);
    }
    if (health.overdue === true) {
      overview.overdue.push(hookId);
      overview.warnings.push(`「${name}」埋设已 ${health.age} 章，超过两倍半衰期（${health.half_life * 2}），建议尽快回收`);
    }
    if (health.blocked) {
      overview.blocked_chains.push({ hookId, blockedBy: [...health.blocked_by] });
      const blockers = health.blocked_by.map((id) => hooks.get(id)?.entity.name ?? id).join("、");
      overview.warnings.push(`「${name}」被「${blockers}」阻塞（依赖尚未回收）`);
    }
  }
  overview.stale.sort();
  overview.overdue.sort();
  overview.blocked_chains.sort((a, b) => (a.hookId < b.hookId ? -1 : a.hookId > b.hookId ? 1 : 0));
  return overview;
}

export function runAnalyzeHookHealth(ctx: ToolContext, _args: AnalyzeHookHealthArgs, signal?: AbortSignal): HookHealthOverview {
  const chapterIndex = buildChapterIndex(ctx);
  const { hooks, hookStatuses } = collectHooks(ctx, signal);
  const written = listHooksWrittenUnresolved(ctx.db, ctx.outlineDir).map((hook) => ({
    id: hook.id,
    name: hook.name,
    status: hook.status,
    expected_resolve_node_id: hook.expectedResolveNodeId,
    expected_resolve_chapter_number: hook.expectedResolveChapterNumber,
    expected_resolve_chapter_title: hook.expectedResolveChapterTitle,
  }));
  return analyzeHookHealthFrom(chapterIndex, hooks, hookStatuses, written, signal);
}

export interface HookNodeEvent {
  nodeId: string;
  nodeName: string;
  chapter: number | null;
}

export interface HookLifecycle {
  hook: EntityRow;
  plant: HookNodeEvent | null;
  advances: HookNodeEvent[];
  resolve: HookNodeEvent | null;
  dormancy: number | null;
  timeline_graph: { events: (HookNodeEvent & { kind: "plant" | "advance" | "resolve" })[] };
}

function toNodeEvent(tree: ReturnType<typeof readOutlineFile>, chapterIndex: ChapterIndex, r: RelationRecord): HookNodeEvent {
  return { nodeId: r.sourceId, nodeName: outlineNodeName(tree, r.sourceId), chapter: chapterIndex.chapterOf(r.sourceId) };
}

export function runTraceHookLifecycle(ctx: ToolContext, args: TraceHookLifecycleArgs, signal?: AbortSignal): HookLifecycle | null {
  const entity = getEntity(ctx.db, args.hook_id);
  if (entity === null || entity.type !== "hook") return null;
  throwIfAborted(signal);

  const tree = readOutlineFile(ctx.outlineDir);
  const chapterIndex = buildChapterIndex(ctx);
  const relations = listRelations(ctx.db, { targetType: "hook", targetId: args.hook_id }, 1, ctx.outlineDir).relations;
  const plants = relations.filter((r) => r.relationType === "plants").map((r) => toNodeEvent(tree, chapterIndex, r));
  const advances = relations.filter((r) => r.relationType === "advances").map((r) => toNodeEvent(tree, chapterIndex, r));
  const resolves = relations.filter((r) => r.relationType === "resolves").map((r) => toNodeEvent(tree, chapterIndex, r));

  const byChapter = (a: HookNodeEvent, b: HookNodeEvent): number => (a.chapter ?? Infinity) - (b.chapter ?? Infinity);
  const plant = plants.length > 0 ? [...plants].sort(byChapter)[0] : null;
  const resolve = resolves.length > 0 ? [...resolves].sort(byChapter).reverse()[0] : null;
  advances.sort(byChapter);

  const lastActive = advances.length > 0 ? advances[advances.length - 1].chapter : plant?.chapter ?? null;
  const dormancy =
    chapterIndex.currentChapter !== null && lastActive !== null ? chapterIndex.currentChapter - lastActive : null;

  const events: HookLifecycle["timeline_graph"]["events"] = [
    ...(plant !== null ? [{ ...plant, kind: "plant" as const }] : []),
    ...advances.map((e) => ({ ...e, kind: "advance" as const })),
    ...(resolve !== null ? [{ ...resolve, kind: "resolve" as const }] : []),
  ].sort((a, b) => (a.chapter ?? Infinity) - (b.chapter ?? Infinity));

  return { hook: entity, plant, advances, resolve, dormancy, timeline_graph: { events } };
}

export interface HookPayoffSuggestion {
  at_node: string;
  reason: string;
}

export function runSuggestHookPayoff(ctx: ToolContext, args: SuggestHookPayoffArgs, signal?: AbortSignal): { suggestions: HookPayoffSuggestion[] } | null {
  const entity = getEntity(ctx.db, args.hook_id);
  if (entity === null || entity.type !== "hook") return null;
  throwIfAborted(signal);

  const tree = readOutlineFile(ctx.outlineDir);
  const chapterIndex = buildChapterIndex(ctx);
  const halfLife = resolveHalfLife(entity.data);
  const plants = listRelations(ctx.db, { targetType: "hook", targetId: args.hook_id, relationType: "plants" }, 1, ctx.outlineDir).relations;
  const plantChapters = chapterNumbersOf(chapterIndex, plants);
  if (plantChapters.length === 0) return { suggestions: [] };
  const plantChapter = Math.min(...plantChapters);
  const idealChapter = plantChapter + halfLife;

  const resolvedNodes = new Set(
    listRelations(ctx.db, { targetType: "hook", targetId: args.hook_id, relationType: "resolves" }, 1, ctx.outlineDir).relations.map((r) => r.sourceId),
  );

  interface ChapterCandidate {
    nodeId: string;
    nodeName: string;
    chapter: number;
  }
  const candidates: ChapterCandidate[] = [];
  const visit = (nodes: readonly OutlineFileNode[]): void => {
    for (const node of nodes) {
      if (node.type === "chapter" && node.deleted !== true && !resolvedNodes.has(node.id)) {
        const chapter = chapterIndex.chapterOf(node.id);
        if (chapter !== null && (chapterIndex.currentChapter === null || chapter >= chapterIndex.currentChapter)) {
          candidates.push({ nodeId: node.id, nodeName: node.title, chapter });
        }
      }
      const children = (node as { children?: readonly OutlineFileNode[] }).children;
      if (children !== undefined) visit(children);
    }
  };
  visit(tree.children);

  candidates.sort((a, b) => Math.abs(a.chapter - idealChapter) - Math.abs(b.chapter - idealChapter));
  const suggestions: HookPayoffSuggestion[] = candidates.slice(0, 3).map((c) => ({
    at_node: c.nodeId,
    reason: `伏笔埋设于第 ${plantChapter} 章（半衰期 ${halfLife}），理想回收点约第 ${idealChapter} 章——「${c.nodeName}」（第 ${c.chapter} 章）节奏匹配，建议在此回收`,
  }));
  return { suggestions };
}

export interface HookOpportunity {
  category: string;
  reason: string;
}

export function runFindHookOpportunities(ctx: ToolContext, args: FindHookOpportunitiesArgs, signal?: AbortSignal): { opportunities: HookOpportunity[] } | null {
  const tree = readOutlineFile(ctx.outlineDir);
  const node = findOutlineNode(tree, args.outline_node_id);
  if (!isVisibleNode(node)) return null;
  throwIfAborted(signal);
  if (node.type !== "chapter") {
    throw new Error(`埋设机会分析仅支持章节点（卷/场景无章级叙事特征）: ${args.outline_node_id}`);
  }

  const subtreeIds = new Set<string>([node.id]);
  const scenes: OutlineFileNode[] = [];
  const collect = (children: readonly OutlineFileNode[] | undefined): void => {
    if (children === undefined) return;
    for (const child of children) {
      if (child.deleted === true) continue;
      subtreeIds.add(child.id);
      if (child.type === "scene") scenes.push(child);
      collect((child as { children?: readonly OutlineFileNode[] }).children);
    }
  };
  collect((node as { children?: readonly OutlineFileNode[] }).children);

  const opportunities: HookOpportunity[] = [];

  const plantsCount = listRelations(ctx.db, { sourceType: "outline_node", relationType: "plants" }, 1, ctx.outlineDir)
    .relations.filter((r) => subtreeIds.has(r.sourceId)).length;
  if (plantsCount === 0) {
    opportunities.push({ category: "mystery", reason: "本章尚无伏笔埋设，适合设置悬念/谜团类伏笔（mystery）" });
  }

  const cast = new Set(
    listRelations(ctx.db, { targetType: "outline_node", relationType: "appears_in" }, 1, ctx.outlineDir)
      .relations.filter((r) => subtreeIds.has(r.targetId))
      .map((r) => r.sourceId),
  );
  if (cast.size >= 2) {
    opportunities.push({ category: "relationship", reason: `本章有 ${cast.size} 个角色在场，适合人物关系类伏笔（relationship）` });
  }

  const extraPersonalHits = scenes.filter((scene) => {
    const levels = scene.data?.conflict_levels;
    return Array.isArray(levels) && levels.includes("extra_personal");
  });
  const typicalExtraPersonal = extraPersonalHits[0];
  if (typicalExtraPersonal !== undefined) {
    opportunities.push({
      category: "world_building",
      reason:
        `本章 ${extraPersonalHits.length}/${scenes.length} 个场景冲突含外部层面（extra_personal），` +
        `最典型：${typicalExtraPersonal.title}——适合世界观类伏笔（world_building）`,
    });
  }

  const shiftedHits = scenes.filter((scene) => {
    const from = scene.data?.value_from;
    const to = scene.data?.value_to;
    return typeof from === "string" && from !== "" && typeof to === "string" && to !== "" && from !== to;
  });
  const typicalShifted = shiftedHits[0];
  if (typicalShifted !== undefined) {
    opportunities.push({
      category: "character_growth",
      reason:
        `本章 ${shiftedHits.length}/${scenes.length} 个场景价值转向，最典型：${typicalShifted.title}` +
        `（${String(typicalShifted.data?.value_from)} → ${String(typicalShifted.data?.value_to)}），` +
        `适合角色成长类伏笔（character_growth）`,
    });
  }

  return { opportunities };
}

export interface HookConflict {
  hook_a: string;
  hook_b: string;
  field: string;
  description: string;
}

export function runDetectHookConflicts(ctx: ToolContext, _args: DetectHookConflictsArgs, signal?: AbortSignal): { conflicts: HookConflict[] } {
  const chapterIndex = buildChapterIndex(ctx);
  const { hooks, hookStatuses } = collectHooks(ctx, signal);
  const conflicts: HookConflict[] = [];

  for (const [hookId, rec] of hooks) {
    throwIfAborted(signal);
    const name = rec.entity.name;
    for (const r of rec.dependsOn) {
      const other = hooks.get(r.targetId);
      if (other === undefined) continue;
      const otherName = other.entity.name;
      if (hookId < r.targetId && other.dependsOn.some((x) => x.targetId === hookId)) {
        conflicts.push({
          hook_a: hookId,
          hook_b: r.targetId,
          field: "depends_on",
          description: `伏笔「${name}」与「${otherName}」互相依赖（循环依赖），永远无法同时回收`,
        });
      }
      if (hookStatuses.get(r.targetId) === "abandoned") {
        conflicts.push({
          hook_a: hookId,
          hook_b: r.targetId,
          field: "depends_on",
          description: `「${name}」依赖的伏笔「${otherName}」已废弃（abandoned），依赖永远无法满足`,
        });
      }
    }
    const plantChapters = chapterNumbersOf(chapterIndex, rec.plants);
    if (plantChapters.length > 0) {
      const plantChapter = Math.min(...plantChapters);
      for (const r of rec.resolves) {
        const chapter = chapterIndex.chapterOf(r.sourceId);
        if (chapter !== null && chapter < plantChapter) {
          conflicts.push({
            hook_a: hookId,
            hook_b: hookId,
            field: "timeline",
            description: `伏笔「${name}」的回收节点（第 ${chapter} 章）早于埋设节点（第 ${plantChapter} 章），时间悖论`,
          });
        }
      }
      for (const r of rec.advances) {
        const chapter = chapterIndex.chapterOf(r.sourceId);
        if (chapter !== null && chapter < plantChapter) {
          conflicts.push({
            hook_a: hookId,
            hook_b: hookId,
            field: "timeline",
            description: `伏笔「${name}」的推进节点（第 ${chapter} 章）早于埋设节点（第 ${plantChapter} 章），时间悖论`,
          });
        }
      }
    }
  }

  const byCodeUnit = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
  conflicts.sort((a, b) => byCodeUnit(a.hook_a, b.hook_a) || byCodeUnit(a.hook_b, b.hook_b));
  return { conflicts };
}
