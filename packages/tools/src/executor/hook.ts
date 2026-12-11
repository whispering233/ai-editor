// 执行类工具：伏笔生命周期复合写（advance_hook / resolve_hook / abandon_hook）——确认后「delta 记 status + relation 插入」一次提交，失败整体回滚。
// 契约（op=set 不用 from / 幂等判重键 / 锚点仅章 / 事务内同步 data.status）见 docs/api/tool-calling.md §执行类（用户通过 GUI 直接操作）与 docs/design/10-data-model.md §4。
// 幂等只查关系记录 ⇒ 关系被**手动物理删**后重复确认会再写一条 delta + relation（语义自洽）；abandon 的幂等判定用 JSON 解析精确比对，**不用** `LIKE`（避免误命中其他字段的 `to=abandoned`）；执行类是短同步事务，**不做** signal 中止检查（入口判定归确认路由）。

import {
  createRelation,
  findExistingLifecycleRelation,
  findExistingStatusDeltaId,
  findOutlineNode,
  insertDelta,
  readOutlineFile,
  readProjectFile,
  updateEntity,
  withTransaction,
} from "@whispering233/ai-editor-db";
import type { DeltaChange, OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { requireChapterNode, requireHook } from "../proposal/types.js";
import { requireString, type ExecutorFn, type ExecutorResult } from "./types.js";

/** 伏笔生命周期终态（planted → progressing → resolved 或 abandoned） */
const TERMINAL_STATUSES = ["resolved", "abandoned"] as const;

/** 取伏笔当前状态（data.status 缺失/空串 → planted——创建即埋设） */
function currentHookStatus(hook: { data: Record<string, unknown> }): string {
  const status = hook.data.status;
  return typeof status === "string" && status !== "" ? status : "planted";
}

/** 终态守卫：终态伏笔不可再推进/回收/废弃（生命周期语义） */
function assertNotTerminal(hook: { data: Record<string, unknown> }, actionLabel: string): void {
  const status = currentHookStatus(hook);
  if ((TERMINAL_STATUSES as readonly string[]).includes(status)) {
    throw new Error(`伏笔已处于终态 ${status}，无法${actionLabel}`);
  }
}

/** 树末章：先序遍历最后一个未软删 `chapter`（当前写作进度末端——`project.json current_position` 未设时的退化锚点）；
 * 无章 → null（调用方抛错：无锚点不可记录）。锚点仅章，故不再取「树末节点」（可能为卷/场景）。 */
function lastChapterNodeId(tree: OutlineFileTree): string | null {
  let last: string | null = null;
  const visit = (node: { id: string; type?: string; deleted?: boolean; children?: unknown[] }): void => {
    if (node.deleted === true) return;
    if (node.type === "chapter") last = node.id;
    const kids = node.children;
    if (kids !== undefined) {
      for (const kid of kids) visit(kid as { id: string; type?: string; deleted?: boolean; children?: unknown[] });
    }
  };
  for (const child of tree.children) visit(child);
  return last;
}

/** abandon 的 delta 锚定节点：废弃是主动放弃（无指定节点，propose_abandon_hook 仅 hook_id + description）——取 project.json current_position（「当前章节」锚点，
 * **须为章**且未软删）；未设置/失效（含存量指向场景/卷）则退化取**树末章**（当前写作进度末端）；大纲无章 → 抛错。 */
function anchorNodeForAbandon(ctx: ToolContext): string {
  const tree = readOutlineFile(ctx.outlineDir);
  const config = readProjectFile(ctx.outlineDir);
  const currentPosition = config?.current_position ?? null;
  if (currentPosition !== null && currentPosition !== "") {
    const node = findOutlineNode(tree, currentPosition);
    if (node !== undefined && node.deleted !== true && node.type === "chapter") return currentPosition;
  }
  const lastChapter = lastChapterNodeId(tree);
  if (lastChapter === null) {
    throw new Error("大纲无可用章节，无法记录伏笔废弃位置");
  }
  return lastChapter;
}

/**
 * 复合写公共骨架（advance/resolve/abandon 共用）：
 * 幂等判重 → 校验（伏笔/节点存在且未软删 + 终态守卫）→ delta 插入 → relation 插入，
 * **withTransaction 一次提交**——任一步抛错整体回滚（失败不产生半状态）。
 * @param relationType advance/resolve 插入的关系类型；abandon 传 null（无关系）
 * @param toStatus delta 记入的目标状态（progressing/resolved/abandoned）
 */
function executeHookTransition(
  ctx: ToolContext,
  proposal: Parameters<ExecutorFn>[1],
  relationType: "advances" | "resolves" | null,
  toStatus: string,
  actionLabel: string,
): ExecutorResult {
  const args = proposal.args;
  const hookId = requireString(args, "hook_id");
  const nodeId = relationType === null ? null : requireString(args, "node_id");
  const description = requireString(args, "description"); // delta_records.description NOT NULL
  return withTransaction(ctx.db, () => {
 // 幂等（含未软删记录）：命中即返回已有 id，不重复写
    if (relationType !== null) {
      const existing = findExistingLifecycleRelation(ctx.db, nodeId!, hookId, relationType);
      if (existing !== null) return { id: existing, duplicated: true };
    } else {
      const existing = findExistingStatusDeltaId(ctx.db, hookId, toStatus);
      if (existing !== null) return { id: existing, duplicated: true };
    }
 // 校验：伏笔存在且 type=hook；推进/回收节点存在且未软删且**为章**（锚点仅章）
    const hook = requireHook(ctx, hookId);
    if (nodeId !== null) requireChapterNode(ctx, nodeId);
 // 终态守卫（resolved/abandoned 不可再推进/回收；废弃时不可再废弃）
    assertNotTerminal(hook, actionLabel);
 // delta：记 status 变化（op=set——物化事实字段不声明 from，裁决 a；见文件头注）
    const changes: DeltaChange[] = [{ field: "status", op: "set", to: toStatus }];
    const delta = insertDelta(ctx.db, {
      nodeId: nodeId ?? anchorNodeForAbandon(ctx),
      targetType: "hook",
      targetId: hookId,
      changes,
      description,
    });
 // **状态同步**：同一事务内浅合并更新 entities.data.status（updateEntity 内部 withTransaction → 嵌套自动升级 SAVEPOINT，整体仍一次提交）；
 // 终态守卫 / 列表摘要与面板分组 / hookStatuses 均读 data.status——不落地则 resolved 后仍可推进（守卫失效）、已回收伏笔仍计 active；幂等命中路径（early return）不更新。
    updateEntity(ctx.db, hookId, { data: { status: toStatus } });
 // relation：advances / resolves（大纲节点 → hook；方向约定）
    if (relationType !== null) {
      const relation = createRelation(
        ctx.db,
        { sourceType: "outline_node", sourceId: nodeId!, targetType: "hook", targetId: hookId, relationType },
        ctx.outlineDir,
      );
      return { id: relation.id };
    }
    return { id: delta.id };
  });
}

/** advance_hook（advance_hook(hook_id, node_id, description) → id） */
export const executeAdvanceHook: ExecutorFn = (ctx, proposal) =>
  executeHookTransition(ctx, proposal, "advances", "progressing", "推进");

/** resolve_hook（resolve_hook(hook_id, node_id, description) → id） */
export const executeResolveHook: ExecutorFn = (ctx, proposal) =>
  executeHookTransition(ctx, proposal, "resolves", "resolved", "回收");

/** abandon_hook（abandon_hook(hook_id, description) → id；仅 delta 记 status=abandoned） */
export const executeAbandonHook: ExecutorFn = (ctx, proposal) =>
  executeHookTransition(ctx, proposal, null, "abandoned", "废弃");
