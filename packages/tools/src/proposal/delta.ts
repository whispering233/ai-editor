// 提案类工具：Delta（propose_add_delta）——只产出提案对象，**不落盘**；tool_result 不含预览细节，确认后 description 取 proposal.summary。
// 生成时校验（锚点仅章、target 不可为 event——event 不产生 Delta、**无豁免**；target **可为大纲节点**：收紧的只是 REST / UI 创建入口，AI 提案通道保持）与 character 不可变 / 已移除字段见 docs/api/tool-calling.md §提案类（需确认）、docs/db/10-db-novel.md「人物 data 分层」；白名单单源 = shared `constants/delta.ts`。

import type { ProposeAddDeltaArgs } from "../schemas/index.js";
import type { ToolContext } from "../context.js";
// 白名单单一事实源：client 与 tools 共消费 shared 常量，禁止各自手抄
import { IMMUTABLE_FIELDS, REMOVED_CHARACTER_FIELDS, SET_ONLY_FIELDS } from "@whispering233/ai-editor-shared";
import { buildProposal, proposalRun, refOutlineNode, requireOutlineNode, resolveEndpoint, type Proposal } from "./types.js";

/** 事实字段守卫：`targetType` 的事实字段（shared `SET_ONLY_FIELDS`）出现非 `set` 的 op → 抛错。 **提案层与 executor 层共用同一实现**（executor 直写 db、
 * 绕过提案层；两处白名单/文案不得漂移）。防御：非对象 change 项静默跳过（与 `computeState` 的坏项防御同风格）。 */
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

/** character 已移除字段守卫：field ∈ shared `REMOVED_CHARACTER_FIELDS` → 抛错。
 * **提案层与 executor 层共用同一实现**（同 `assertFactFieldsSetOnly` 模式）；防御：非对象 change 项静默跳过。 */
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

/** 产出追加 Delta 提案 */
export function buildProposeAddDelta(ctx: ToolContext, args: ProposeAddDeltaArgs): Proposal {
  const node = requireOutlineNode(ctx, args.node_id);
 // 锚点仅章：卷/场景拒绝——与 REST 路径 assertDeltaAnchorChapter 同口径
  if (node.type !== "chapter") {
    throw new Error(`变更记录的触发节点须为章（卷/场景不承载变更记录）: ${args.node_id}`);
  }
  const target = resolveEndpoint(ctx, args.target);
 // event（时间轴事件）不产生 Delta——AI 提案通道与 REST 创建路径一致拒绝
 //（outline_node 有显式豁免，event 无豁免）
  if (target.type === "event") {
    throw new Error(`event（时间轴事件）不产生 Delta，变更目标无效: ${args.target}`);
  }
 // character 不可变字段：role/description 不参与变更记录（请直接编辑）
 // 白名单单一事实源 = shared `IMMUTABLE_FIELDS`（与前端字段下拉同源，禁止手抄）
  if (target.type === "character") {
    const immutable = IMMUTABLE_FIELDS.character ?? [];
    for (const change of args.changes) {
      const field = (change as { field?: unknown } | null)?.field;
      if (typeof field === "string" && immutable.includes(field)) {
        throw new Error(`character 的不可变字段不参与变更记录（请直接编辑）: ${field}`);
      }
    }
  }
 // character 已移除字段：status/abilities 已从 schema 移除——写入只是脏键残留
 // （守卫实现与 executor 同源，白名单来自 shared `REMOVED_CHARACTER_FIELDS`）
  assertRemovedCharacterFields(target.type, args.changes);
 // 事实字段只能用 set：hook.status 用 update/from 重放必然假冲突（写路径同步了最新值）
  assertFactFieldsSetOnly(target.type, args.changes);
  return buildProposal(
    ctx,
    "propose_add_delta",
    { node_id: args.node_id, target_type: target.type, target_id: args.target, changes: args.changes },
    [refOutlineNode(node), target.ref],
    `为节点「${node.title}」追加 ${args.changes.length} 项属性变更（目标: ${args.target}）`,
  );
}

/** propose_add_delta run */
export const runProposeAddDelta = proposalRun(buildProposeAddDelta);
