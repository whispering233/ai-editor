import {
  buildProposeAbandonHook,
  buildProposeAddDelta,
  buildProposeAddRelation,
  buildProposeAdvanceHook,
  buildProposeCreateEntity,
  buildProposeCreateHook,
  buildProposeCreateReference,
  buildProposeDeleteEntity,
  buildProposeDeleteNode,
  buildProposeMoveNode,
  buildProposeOutlineNode,
  buildProposeRemoveRelation,
  buildProposeReorderTimepoints,
  buildProposeResolveHook,
  buildProposeUpdateEntity,
  buildProposeUpdateHook,
  buildProposeUpdateOutlineNode,
  type Proposal,
  type ToolContext,
} from "@whispering233/ai-editor-tools";
import type { ProposalPayload, ProposalSink } from "./tools.js";

export type { Proposal };

export const PROPOSAL_TTL_MS = 10 * 60_000;

export const PROPOSAL_MAX_COUNT = 200;

export interface ProposalStore {
  set(proposal: Proposal): void;
  get(proposalId: string, projectId: string): Proposal | null;
  peek(proposalId: string): Proposal | null;
  remove(proposalId: string): void;
  clear(): void;
  size(): number;
}

export interface ProposalStoreOptions {
  ttlMs?: number;
  maxCount?: number;
}

export function createProposalStore(options: ProposalStoreOptions = {}): ProposalStore {
  const ttlMs = options.ttlMs ?? PROPOSAL_TTL_MS;
  const maxCount = options.maxCount ?? PROPOSAL_MAX_COUNT;
  const entries = new Map<string, { proposal: Proposal; expiresAt: number }>();
  const isExpired = (entry: { proposal: Proposal; expiresAt: number }): boolean => Date.now() >= entry.expiresAt;
  const liveEntry = (proposalId: string): { proposal: Proposal; expiresAt: number } | null => {
    const entry = entries.get(proposalId);
    if (entry === undefined) return null;
    if (!isExpired(entry)) return entry;
    entries.delete(proposalId);
    return null;
  };
  const sweepExpired = (): void => {
    for (const [id, entry] of entries) {
      if (isExpired(entry)) entries.delete(id);
    }
  };
  return {
    set(proposal) {
      sweepExpired();
      const createdAtMs = Date.parse(proposal.createdAt);
      entries.set(proposal.proposal_id, {
        proposal,
        expiresAt: Number.isNaN(createdAtMs) ? 0 : createdAtMs + ttlMs,
      });
      while (entries.size > maxCount) {
        let oldestId: string | null = null;
        let oldestTime = Number.POSITIVE_INFINITY;
        for (const [id, entry] of entries) {
          const t = Date.parse(entry.proposal.createdAt);
          if (t < oldestTime) {
            oldestTime = t;
            oldestId = id;
          }
        }
        if (oldestId === null) break;
        entries.delete(oldestId);
      }
    },
    get(proposalId, projectId) {
      const entry = liveEntry(proposalId);
      if (entry === null) return null;
      if (entry.proposal.project_id !== projectId) return null;
      return entry.proposal;
    },
    peek(proposalId) {
      const entry = liveEntry(proposalId);
      return entry === null ? null : entry.proposal;
    },
    remove(proposalId) {
      entries.delete(proposalId);
    },
    clear() {
      entries.clear();
    },
    size() {
      return entries.size;
    },
  };
}

export const defaultProposalStore: ProposalStore = createProposalStore();

export type ProposalBuilder = (ctx: ToolContext, args: unknown) => Proposal;

export const PROPOSAL_BUILDERS: Record<string, ProposalBuilder> = {
  propose_create_entity: (ctx, args) => buildProposeCreateEntity(ctx, args as never),
  propose_update_entity: (ctx, args) => buildProposeUpdateEntity(ctx, args as never),
  propose_delete_entity: (ctx, args) => buildProposeDeleteEntity(ctx, args as never),
  propose_add_relation: (ctx, args) => buildProposeAddRelation(ctx, args as never),
  propose_remove_relation: (ctx, args) => buildProposeRemoveRelation(ctx, args as never),
  propose_add_delta: (ctx, args) => buildProposeAddDelta(ctx, args as never),
  propose_outline_node: (ctx, args) => buildProposeOutlineNode(ctx, args as never),
  propose_move_node: (ctx, args) => buildProposeMoveNode(ctx, args as never),
  propose_delete_node: (ctx, args) => buildProposeDeleteNode(ctx, args as never),
  propose_update_outline_node: (ctx, args) => buildProposeUpdateOutlineNode(ctx, args as never),
  propose_create_hook: (ctx, args) => buildProposeCreateHook(ctx, args as never),
  propose_update_hook: (ctx, args) => buildProposeUpdateHook(ctx, args as never),
  propose_advance_hook: (ctx, args) => buildProposeAdvanceHook(ctx, args as never),
  propose_resolve_hook: (ctx, args) => buildProposeResolveHook(ctx, args as never),
  propose_abandon_hook: (ctx, args) => buildProposeAbandonHook(ctx, args as never),
  propose_reorder_timepoints: (ctx, args) => buildProposeReorderTimepoints(ctx, args as never),
  propose_create_reference: (ctx, args) => buildProposeCreateReference(ctx, args as never),
};

export interface CreateProposalSinkOptions {
  store?: ProposalStore;
}

interface ProposalRunResult {
  proposal_id: string;
  summary: string;
}

export function createProposalSink(options: CreateProposalSinkOptions = {}): ProposalSink {
  const store = options.store ?? defaultProposalStore;
  return ({ toolName, params, result, toolContext }) => {
    const builder = PROPOSAL_BUILDERS[toolName];
    if (builder === undefined) return undefined;
    const runResult = parseProposalRunResult(toolName, result);
    const proposal: Proposal = { ...builder(toolContext, params), proposal_id: runResult.proposal_id };
    store.set(proposal);
    return toProposalPayload(proposal);
  };
}

function parseProposalRunResult(toolName: string, result: unknown): ProposalRunResult {
  if (typeof result !== "object" || result === null) {
    throw new Error(`提案工具 ${toolName} 返回结果不符合（缺 proposal_id）`);
  }
  const record = result as { proposal_id?: unknown; summary?: unknown };
  if (typeof record.proposal_id !== "string") {
    throw new Error(`提案工具 ${toolName} 返回结果不符合（缺 proposal_id）`);
  }
  return {
    proposal_id: record.proposal_id,
    summary: typeof record.summary === "string" ? record.summary : "",
  };
}

export function toProposalPayload(proposal: Proposal): ProposalPayload {
  return {
    proposal_id: proposal.proposal_id,
    type: proposal.type,
    preview: {
      summary: proposal.summary,
      ...(proposal.preview ?? { type: proposal.type, args: proposal.args }),
    },
  };
}
