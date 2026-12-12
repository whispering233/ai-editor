import { getEntity } from "@whispering233/ai-editor-db";
import { nowIso } from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import { generateRuntimeId } from "@whispering233/ai-editor-shared";
import type { EntityRow, OutlineFileNode, OutlineNodeType, RelationRow } from "@whispering233/ai-editor-shared";
import { findOutlineNode, readOutlineFile } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import { throwIfAborted } from "../analysis/utils.js";

export type ProposalReferenceKind = "entity" | "relation" | "delta" | "outline_node";

export interface ProposalReference {
  kind: ProposalReferenceKind;
  id: string;
  updated_at: string;
  check?: "version" | "exists";
}

export interface Proposal {
  proposal_id: string;
  type: string;
  args: Record<string, unknown>;
  project_id: string;
  references: ProposalReference[];
  summary: string;
  preview?: Record<string, unknown>;
  createdAt: string;
}

export interface ToolProposalResult {
  proposal_id: string;
  summary: string;
}

export function buildProposal(
  ctx: ToolContext,
  type: string,
  args: Record<string, unknown>,
  references: ProposalReference[],
  summary: string,
  preview?: Record<string, unknown>,
): Proposal {
  return {
    proposal_id: generateRuntimeId("proposal"),
    type,
    args,
    project_id: ctx.projectId,
    references,
    summary,
    ...(preview === undefined ? {} : { preview }),
    createdAt: nowIso(),
  };
}

export function refEntity(row: EntityRow): ProposalReference {
  return { kind: "entity", id: row.id, updated_at: row.updated_at };
}

export function refRelation(row: RelationRow): ProposalReference {
  return { kind: "relation", id: row.id, updated_at: row.updated_at };
}

export function refOutlineNode(node: OutlineFileNode): ProposalReference {
  return { kind: "outline_node", id: node.id, updated_at: node.updated_at };
}

export function refOutlineNodeExists(node: OutlineFileNode): ProposalReference {
  return { kind: "outline_node", id: node.id, updated_at: node.updated_at, check: "exists" };
}

export function resolveEndpoint(
  ctx: ToolContext,
  id: string,
): { type: string; nodeType?: OutlineNodeType; ref: ProposalReference } {
  if (id === "root") {
    throw new Error(`端点不存在或已软删: ${id}`);
  }
  const entity = getEntity(ctx.db, id);
  if (entity !== null) {
    return { type: entity.type, ref: refEntity(entity) };
  }
  const node = findOutlineNode(readOutlineFile(ctx.outlineDir), id);
  if (node !== undefined && node.deleted !== true) {
    return { type: "outline_node", nodeType: node.type, ref: refOutlineNode(node) };
  }
  throw new Error(`端点不存在或已软删: ${id}`);
}

export function requireOutlineNode(ctx: ToolContext, nodeId: string): OutlineFileNode {
  const node = findOutlineNode(readOutlineFile(ctx.outlineDir), nodeId);
  if (!isVisibleNode(node)) {
    throw new Error(`大纲节点不存在或已软删: ${nodeId}`);
  }
  return node;
}

export function requireChapterNode(ctx: ToolContext, nodeId: string, label = "伏笔锚点"): OutlineFileNode {
  const node = requireOutlineNode(ctx, nodeId);
  if (node.type !== "chapter") {
    throw new Error(`${label}须为章（卷/场景不承载）: ${nodeId}`);
  }
  return node;
}

export function requireHook(ctx: ToolContext, hookId: string): EntityRow {
  const entity = getEntity(ctx.db, hookId);
  if (entity === null || entity.type !== "hook") {
    throw new Error(`伏笔不存在或已软删: ${hookId}`);
  }
  return entity;
}

export function checkProposalAborted(signal?: AbortSignal): void {
  throwIfAborted(signal);
}

export function proposalRun<Args>(
  build: (ctx: ToolContext, args: Args) => Proposal,
): (ctx: ToolContext, args: Args, signal?: AbortSignal) => ToolProposalResult {
  return (ctx, args, signal) => {
    checkProposalAborted(signal);
    const proposal = build(ctx, args);
    return { proposal_id: proposal.proposal_id, summary: proposal.summary };
  };
}
