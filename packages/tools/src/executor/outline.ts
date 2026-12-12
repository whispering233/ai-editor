import { createOutlineNode, deleteOutlineNode, moveOutlineNode, nowIso, updateOutlineNodeInfo } from "@whispering233/ai-editor-db";
import type { OutlineNodeType } from "@whispering233/ai-editor-shared";
import { requireChapterNode, requireOutlineNode } from "../proposal/types.js";
import { requireNumber, requireRecord, requireString, type ExecutorFn } from "./types.js";

export const executeCreateOutlineNode: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const parentId = args.parent_id === undefined ? "root" : requireString(args, "parent_id");
  const node = createOutlineNode(ctx.outlineDir, {
    type: requireString(args, "type") as Exclude<OutlineNodeType, "root">,
    title: requireString(args, "title"),
    parentId,
    updatedAt: nowIso(),
  });
  return { id: node.id };
};

export const executeMoveNode: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const nodeId = requireString(args, "node_id");
  const result = moveOutlineNode(
    ctx.outlineDir,
    nodeId,
    {
      parentId: requireString(args, "parent_id"),
      order: requireNumber(args, "order"),
    },
    nowIso(),
  );
  return { id: nodeId, ...result };
};

export const executeDeleteNode: ExecutorFn = (ctx, proposal) => {
  const nodeId = requireString(proposal.args, "node_id");
  const { children } = deleteOutlineNode(ctx.outlineDir, nodeId, nowIso());
  return { id: nodeId, deleted: true, cascadedChildren: children };
};

function requirePatchString(patches: Record<string, unknown>, key: string): string {
  const v = patches[key];
  if (typeof v !== "string") throw new Error(`执行参数缺失或非法: ${key}`);
  return v;
}

export const executeUpdateOutlineNode: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const nodeId = requireString(args, "node_id");
  const patches = requireRecord(args, "patches");
  const hasResultSummary = patches.result_summary !== undefined;
  const node = hasResultSummary
    ? requireChapterNode(ctx, nodeId, "实际摘要")
    : requireOutlineNode(ctx, nodeId);
  const patch: { title?: string; summary?: string; data?: Record<string, unknown> } = {};
  if (patches.title !== undefined) patch.title = requirePatchString(patches, "title");
  if (patches.summary !== undefined) patch.summary = requirePatchString(patches, "summary");
  if (hasResultSummary) {
    patch.data = { result_summary: requirePatchString(patches, "result_summary") };
  }
  updateOutlineNodeInfo(ctx.outlineDir, nodeId, patch, nowIso());
  return { id: node.id, updated: true };
};
