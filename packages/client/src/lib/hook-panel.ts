import type {
  DeltaChange,
  EntitySummary,
  OutlineTree,
  ProjectConfig,
} from "@whispering233/ai-editor-shared";
import {
  ApiError,
  createDelta,
  createRelation,
  updateEntity,
  type CreateRelationBody,
  type RelationSummaryItem,
  type WrittenUnresolvedHookItem,
} from "./api";
import { chapterNodeExists, chapterNodeOptions } from "./outline-tree";

export type HookGroupKey = "active" | "resolved" | "abandoned";

export function hookGroupOf(status: unknown): HookGroupKey {
  if (status === "resolved") return "resolved";
  if (status === "abandoned") return "abandoned";
  return "active";
}

export interface HookGroups {
  active: EntitySummary[];
  resolved: EntitySummary[];
  abandoned: EntitySummary[];
}

export function groupHooksByStatus(items: readonly EntitySummary[]): HookGroups {
  const groups: HookGroups = { active: [], resolved: [], abandoned: [] };
  for (const item of items) groups[hookGroupOf(item.summary.status)].push(item);
  return groups;
}

export const WRITTEN_UNRESOLVED_LABEL = "已写未回收";

export function writtenUnresolvedByHookId(
  hooks: readonly WrittenUnresolvedHookItem[],
): Map<string, WrittenUnresolvedHookItem> {
  return new Map(hooks.map((hook) => [hook.id, hook]));
}

export function filterWrittenUnresolved(
  items: readonly EntitySummary[],
  byHookId: Map<string, WrittenUnresolvedHookItem>,
  only: boolean,
): EntitySummary[] {
  return only ? items.filter((item) => byHookId.has(item.id)) : [...items];
}

export function hookPanelWrittenState(input: {
  failed: boolean;
  enabled: boolean;
  count: number;
}): "error" | "empty" | "list" {
  if (input.enabled && input.failed) return "error";
  if (input.count === 0) return "empty";
  return "list";
}

export function relationsOfType(
  relations: readonly RelationSummaryItem[],
  relationType: string,
): RelationSummaryItem[] {
  return relations.filter((r) => r.relationType === relationType);
}

export function dependencyNames(
  relations: readonly RelationSummaryItem[],
  hookId: string,
): string[] {
  return relationsOfType(relations, "depends_on")
    .filter((r) => r.sourceId === hookId)
    .map((r) => r.targetName ?? r.targetId);
}

export function dependentNames(
  relations: readonly RelationSummaryItem[],
  hookId: string,
): string[] {
  return relationsOfType(relations, "depends_on")
    .filter((r) => r.targetId === hookId)
    .map((r) => r.sourceName ?? r.sourceId);
}

export function dependentsCount(relations: readonly RelationSummaryItem[], hookId: string): number {
  return dependentNames(relations, hookId).length;
}

export function involvesNames(relations: readonly RelationSummaryItem[], hookId: string): string[] {
  return relationsOfType(relations, "involves").map((r) =>
    r.sourceId === hookId ? (r.targetName ?? r.targetId) : (r.sourceName ?? r.sourceId),
  );
}

export interface DepChainNode {
  hookId: string;
  name: string;
  depth: number;
}

export const MAX_CHAIN_DEPTH = 3;

export function expandDependencyChain(args: {
  startHookId: string;
  depsOf: ReadonlyMap<string, readonly RelationSummaryItem[]>;
  names: ReadonlyMap<string, string>;
  maxDepth?: number;
}): DepChainNode[] {
  const maxDepth = args.maxDepth ?? MAX_CHAIN_DEPTH;
  const result: DepChainNode[] = [];
  const visited = new Set<string>([args.startHookId]);
  const queue: Array<{ hookId: string; depth: number }> = [{ hookId: args.startHookId, depth: 0 }];
  while (queue.length > 0) {
    const { hookId, depth } = queue.shift()!;
    result.push({ hookId, name: args.names.get(hookId) ?? hookId, depth });
    if (depth >= maxDepth) continue;
    for (const r of args.depsOf.get(hookId) ?? []) {
      if (r.relationType !== "depends_on" || r.sourceId !== hookId) continue;
      if (visited.has(r.targetId)) continue;
      visited.add(r.targetId);
      queue.push({ hookId: r.targetId, depth: depth + 1 });
    }
  }
  return result;
}

export function lastChapterNode(tree: OutlineTree | null): string | null {
  const options = chapterNodeOptions(tree);
  return options.length === 0 ? null : options[options.length - 1].id;
}

export function anchorNodeForAbandon(
  config: ProjectConfig | null,
  tree: OutlineTree | null,
): string | null {
  const cp = config?.currentPosition;
  if (cp !== null && cp !== undefined && cp !== "" && chapterNodeExists(tree, cp)) return cp;
  return lastChapterNode(tree);
}

export type HookLifecycleKind = "advance" | "resolve" | "abandon";

export const LIFECYCLE_STATUS: Record<HookLifecycleKind, string> = {
  advance: "progressing",
  resolve: "resolved",
  abandon: "abandoned",
};

export const LIFECYCLE_RELATION_TYPE: Record<Exclude<HookLifecycleKind, "abandon">, string> = {
  advance: "advances",
  resolve: "resolves",
};

export function buildStatusDeltaChange(to: string): DeltaChange {
  return { field: "status", op: "set", to };
}

function hookRelationBody(nodeId: string, hookId: string, relationType: string): CreateRelationBody {
  return {
    source_type: "outline_node",
    source_id: nodeId,
    target_type: "hook",
    target_id: hookId,
    relation_type: relationType,
  };
}

export function buildLifecycleRelationBody(
  kind: Exclude<HookLifecycleKind, "abandon">,
  hookId: string,
  nodeId: string,
): CreateRelationBody {
  return hookRelationBody(nodeId, hookId, LIFECYCLE_RELATION_TYPE[kind]);
}

export function buildPlantRelationBody(hookId: string, plantNodeId: string): CreateRelationBody {
  return hookRelationBody(plantNodeId, hookId, "plants");
}

export function buildStatusSyncData(to: string): Record<string, unknown> {
  return { status: to };
}

export interface LifecycleWriteInput {
  kind: "advance" | "resolve";
  hookId: string;
  nodeId: string;
  description: string;
}

function createHookDeltaChange(
  nodeId: string,
  hookId: string,
  to: string,
  description: string,
): Promise<unknown> {
  return createDelta({
    node_id: nodeId,
    target_type: "hook",
    target_id: hookId,
    changes: [buildStatusDeltaChange(to)],
    description,
  });
}

export async function runLifecycleWrite(input: LifecycleWriteInput): Promise<void> {
  const to = LIFECYCLE_STATUS[input.kind];
  await createHookDeltaChange(input.nodeId, input.hookId, to, input.description);
  try {
    await createRelation(buildLifecycleRelationBody(input.kind, input.hookId, input.nodeId));
  } catch (err) {
    if (!(err instanceof ApiError && err.code === "RELATION_EXISTS")) throw err;
  }
  await updateEntity("hook", input.hookId, { data: buildStatusSyncData(to) });
}

export interface AbandonWriteInput {
  hookId: string;
  nodeId: string;
  description: string;
}

export async function runAbandonWrite(input: AbandonWriteInput): Promise<void> {
  await createHookDeltaChange(input.nodeId, input.hookId, "abandoned", input.description);
  await updateEntity("hook", input.hookId, { data: buildStatusSyncData("abandoned") });
}
