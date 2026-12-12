import { listEntityRows, listRelations } from "@whispering233/ai-editor-db";
import { ENTITY_TYPES, RELATION_TYPES, RELATION_TYPE_META } from "@whispering233/ai-editor-shared";
import type { EntityRow, EntityType, RelationRecord } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { isEntityType, throwIfAborted } from "./utils.js";
import type { DetectConflictsArgs } from "../schemas/index.js";

export interface ConflictIssue {
  entity_a: string;
  entity_b: string;
  field: string;
  rule: ConflictRule;
  severity: ConflictSeverity;
  description: string;
}

export type ConflictRule = "symmetric_missing" | "mutually_exclusive" | "mutual_kill";
export type ConflictSeverity = "error" | "warning";

const SYMMETRIC_RELATION_TYPES: readonly string[] = RELATION_TYPES.filter(
  (t) => RELATION_TYPE_META[t].symmetric === true,
);

const MUTUALLY_EXCLUSIVE_PAIRS: ReadonlyArray<readonly [string, string]> = [["ally", "rival"]] as const;

const KILLS_RELATION_TYPE = "kills" as const;

function nameOf(entities: readonly EntityRow[], id: string): string {
  return entities.find((e) => e.id === id)?.name ?? id;
}

interface DirectedPair {
  a: string;
  b: string;
  ab: Set<string>;
  ba: Set<string>;
}

export interface DetectConflictsOptions {
  types?: readonly EntityType[];
  relation_filter?: readonly string[];
}

export function detectConflictsFrom(
  entities: readonly EntityRow[],
  relations: readonly RelationRecord[],
  options: DetectConflictsOptions = {},
  signal?: AbortSignal,
): { conflicts: ConflictIssue[] } {
  const types = options.types;
  const relFilter = options.relation_filter !== undefined ? new Set<string>(options.relation_filter) : null;
  throwIfAborted(signal);

  const typeFilter = types !== undefined ? new Set(types) : null;
  const relevant = relations.filter(
    (r) =>
      isEntityType(r.sourceType) &&
      isEntityType(r.targetType) &&
      (typeFilter === null || typeFilter.has(r.sourceType as EntityType)) &&
      (typeFilter === null || typeFilter.has(r.targetType as EntityType)) &&
      (relFilter === null || relFilter.has(r.relationType)),
  );
  throwIfAborted(signal);

  const pairs = new Map<string, DirectedPair>();
  for (const r of relevant) {
    const [a, b] = r.sourceId < r.targetId ? [r.sourceId, r.targetId] : [r.targetId, r.sourceId];
    let pair = pairs.get(`${a}|${b}`);
    if (pair === undefined) {
      pair = { a, b, ab: new Set(), ba: new Set() };
      pairs.set(`${a}|${b}`, pair);
    }
    if (r.sourceId === pair.a) pair.ab.add(r.relationType);
    else pair.ba.add(r.relationType);
  }

  const conflicts: ConflictIssue[] = [];
  for (const pair of pairs.values()) {
    throwIfAborted(signal);
    const nameA = nameOf(entities, pair.a);
    const nameB = nameOf(entities, pair.b);
    for (const sym of SYMMETRIC_RELATION_TYPES) {
      if (relFilter !== null && !relFilter.has(sym)) continue;
      const hasAb = pair.ab.has(sym);
      const hasBa = pair.ba.has(sym);
      if (hasAb && !hasBa) {
        conflicts.push({
          entity_a: pair.a,
          entity_b: pair.b,
          field: "relations",
          rule: "symmetric_missing",
          severity: "error",
          description: `「${nameA}」对「${nameB}」存在单向 ${sym} 关系，反向缺失（对称关系应双向建立）`,
        });
      } else if (hasBa && !hasAb) {
        conflicts.push({
          entity_a: pair.b,
          entity_b: pair.a,
          field: "relations",
          rule: "symmetric_missing",
          severity: "error",
          description: `「${nameB}」对「${nameA}」存在单向 ${sym} 关系，反向缺失（对称关系应双向建立）`,
        });
      }
    }
    for (const [x, y] of MUTUALLY_EXCLUSIVE_PAIRS) {
      if (relFilter !== null && (!relFilter.has(x) || !relFilter.has(y))) continue;
      const both = (pair.ab.has(x) && (pair.ab.has(y) || pair.ba.has(y))) || (pair.ba.has(x) && (pair.ab.has(y) || pair.ba.has(y)));
      if (both) {
        conflicts.push({
          entity_a: pair.a,
          entity_b: pair.b,
          field: "relations",
          rule: "mutually_exclusive",
          severity: "warning",
          description: `「${nameA}」与「${nameB}」同时存在 ${x} 与 ${y} 关系（互斥关系并存，设定矛盾）`,
        });
      }
    }
    if (relFilter === null || relFilter.has(KILLS_RELATION_TYPE)) {
      if (pair.ab.has(KILLS_RELATION_TYPE) && pair.ba.has(KILLS_RELATION_TYPE)) {
        conflicts.push({
          entity_a: pair.a,
          entity_b: pair.b,
          field: "relations",
          rule: "mutual_kill",
          severity: "error",
          description: `「${nameA}」与「${nameB}」互相击杀（双向 ${KILLS_RELATION_TYPE}），死亡设定矛盾`,
        });
      }
    }
  }

  const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  conflicts.sort((x, y) => byCodeUnit(x.entity_a, y.entity_a) || byCodeUnit(x.entity_b, y.entity_b));
  return { conflicts };
}

export function runDetectConflicts(
  ctx: ToolContext,
  args: DetectConflictsArgs,
  signal?: AbortSignal,
): { conflicts: ConflictIssue[] } {
  const entities = listEntityRows(ctx.db, args.types ?? ENTITY_TYPES);
  const relations = listRelations(ctx.db, {}, 1, ctx.outlineDir).relations;
  throwIfAborted(signal);
  return detectConflictsFrom(
    entities,
    relations,
    { types: args.types, relation_filter: args.relation_filter },
    signal,
  );
}
