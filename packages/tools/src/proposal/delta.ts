import type { ProposeAddDeltaArgs } from "../schemas/index.js";
import type { ToolContext } from "../context.js";
import { IMMUTABLE_FIELDS, REMOVED_CHARACTER_FIELDS, SET_ONLY_FIELDS } from "@whispering233/ai-editor-shared";
import { buildProposal, proposalRun, refOutlineNode, requireOutlineNode, resolveEndpoint, type Proposal } from "./types.js";

export function assertFactFieldsSetOnly(targetType: string, changes: readonly unknown[]): void {
  const setOnlyFields = SET_ONLY_FIELDS[targetType];
  if (setOnlyFields === undefined) return;
  for (const change of changes) {
    const c = change as { field?: unknown; op?: unknown } | null;
    const field = c === null || typeof c !== "object" ? undefined : c.field;
    if (typeof field === "string" && setOnlyFields.includes(field) && c?.op !== "set") {
      throw new Error(
        `${targetType} 的 ${field} 是写路径同步的事实字段，变更记录只能用 op=set（当前 op=${String(c?.op ?? "(缺失)")}）`,
      );
    }
  }
}

export function assertRemovedCharacterFields(targetType: string, changes: readonly unknown[]): void {
  if (targetType !== "character") return;
  for (const change of changes) {
    const c = change as { field?: unknown } | null;
    const field = c === null || typeof c !== "object" ? undefined : c.field;
    if (typeof field === "string" && REMOVED_CHARACTER_FIELDS.includes(field)) {
      throw new Error(`character 的 ${field} 字段已移除（请改用可变字段/能力面板）`);
    }
  }
}

export function buildProposeAddDelta(ctx: ToolContext, args: ProposeAddDeltaArgs): Proposal {
  const node = requireOutlineNode(ctx, args.node_id);
  if (node.type !== "chapter") {
    throw new Error(`变更记录的触发节点须为章（卷/场景不承载变更记录）: ${args.node_id}`);
  }
  const target = resolveEndpoint(ctx, args.target);
  if (target.type === "event") {
    throw new Error(`event（时间轴事件）不产生 Delta，变更目标无效: ${args.target}`);
  }
  if (target.type === "character") {
    const immutable = IMMUTABLE_FIELDS.character ?? [];
    for (const change of args.changes) {
      const field = (change as { field?: unknown } | null)?.field;
      if (typeof field === "string" && immutable.includes(field)) {
        throw new Error(`character 的不可变字段不参与变更记录（请直接编辑）: ${field}`);
      }
    }
  }
  assertRemovedCharacterFields(target.type, args.changes);
  assertFactFieldsSetOnly(target.type, args.changes);
  return buildProposal(
    ctx,
    "propose_add_delta",
    { node_id: args.node_id, target_type: target.type, target_id: args.target, changes: args.changes },
    [refOutlineNode(node), target.ref],
    `为节点「${node.title}」追加 ${args.changes.length} 项属性变更（目标: ${args.target}）`,
  );
}

export const runProposeAddDelta = proposalRun(buildProposeAddDelta);
