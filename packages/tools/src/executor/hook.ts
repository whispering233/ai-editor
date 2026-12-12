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

const TERMINAL_STATUSES = ["resolved", "abandoned"] as const;

function currentHookStatus(hook: { data: Record<string, unknown> }): string {
  const status = hook.data.status;
  return typeof status === "string" && status !== "" ? status : "planted";
}

function assertNotTerminal(hook: { data: Record<string, unknown> }, actionLabel: string): void {
  const status = currentHookStatus(hook);
  if ((TERMINAL_STATUSES as readonly string[]).includes(status)) {
    throw new Error(`伏笔已处于终态 ${status}，无法${actionLabel}`);
  }
}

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
  const description = requireString(args, "description");
  return withTransaction(ctx.db, () => {
    if (relationType !== null) {
      const existing = findExistingLifecycleRelation(ctx.db, nodeId!, hookId, relationType);
      if (existing !== null) return { id: existing, duplicated: true };
    } else {
      const existing = findExistingStatusDeltaId(ctx.db, hookId, toStatus);
      if (existing !== null) return { id: existing, duplicated: true };
    }
    const hook = requireHook(ctx, hookId);
    if (nodeId !== null) requireChapterNode(ctx, nodeId);
    assertNotTerminal(hook, actionLabel);
    const changes: DeltaChange[] = [{ field: "status", op: "set", to: toStatus }];
    const delta = insertDelta(ctx.db, {
      nodeId: nodeId ?? anchorNodeForAbandon(ctx),
      targetType: "hook",
      targetId: hookId,
      changes,
      description,
    });
    updateEntity(ctx.db, hookId, { data: { status: toStatus } });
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

export const executeAdvanceHook: ExecutorFn = (ctx, proposal) =>
  executeHookTransition(ctx, proposal, "advances", "progressing", "推进");

export const executeResolveHook: ExecutorFn = (ctx, proposal) =>
  executeHookTransition(ctx, proposal, "resolves", "resolved", "回收");

export const executeAbandonHook: ExecutorFn = (ctx, proposal) =>
  executeHookTransition(ctx, proposal, null, "abandoned", "废弃");
