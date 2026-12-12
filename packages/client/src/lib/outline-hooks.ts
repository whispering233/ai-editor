import { HOOK_RELATION_TYPES } from "@whispering233/ai-editor-shared";
import type { RelationSummaryItem } from "./api";

export const HOOK_MARK_TYPES = HOOK_RELATION_TYPES;

export type HookMarkType = (typeof HOOK_MARK_TYPES)[number];

export interface NodeHookMark {
  relationType: HookMarkType;
  hookId: string;
  hookName: string;
}

export const HOOK_MARK_TYPE_ORDER: readonly HookMarkType[] = HOOK_RELATION_TYPES;

function typeRank(relationType: string): number {
  const idx = HOOK_MARK_TYPE_ORDER.indexOf(relationType as HookMarkType);
  return idx === -1 ? HOOK_MARK_TYPE_ORDER.length : idx;
}

export function buildNodeHookMarks(
  relations: readonly RelationSummaryItem[],
): Map<string, NodeHookMark[]> {
  const marksByNode = new Map<string, NodeHookMark[]>();
  for (const r of relations) {
    if (!HOOK_MARK_TYPES.includes(r.relationType as HookMarkType)) continue;
    if (r.sourceType !== "outline_node" || r.targetType !== "hook") continue;
    const mark: NodeHookMark = {
      relationType: r.relationType as HookMarkType,
      hookId: r.targetId,
      hookName: r.targetName ?? r.targetId,
    };
    const list = marksByNode.get(r.sourceId);
    if (list === undefined) marksByNode.set(r.sourceId, [mark]);
    else list.push(mark);
  }
  for (const list of marksByNode.values()) {
    list.sort(
      (a, b) =>
        typeRank(a.relationType) - typeRank(b.relationType) ||
        (a.hookName < b.hookName ? -1 : a.hookName > b.hookName ? 1 : 0) ||
        (a.hookId < b.hookId ? -1 : a.hookId > b.hookId ? 1 : 0),
    );
  }
  return marksByNode;
}
