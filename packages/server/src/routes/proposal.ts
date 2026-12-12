import { Hono } from "hono";
import { defaultProposalStore } from "@whispering233/ai-editor-agent";
import { executeProposal } from "@whispering233/ai-editor-tools";
import type { Proposal, ProposalReference } from "@whispering233/ai-editor-tools";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { proposalConfirmResSchema, proposalRejectResSchema } from "@whispering233/ai-editor-shared/schemas";
import { findOutlineNode, getDeltaRow, getEntity, getRelation, readOutlineFile } from "@whispering233/ai-editor-db";
import { HttpError, okParsed } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

export const proposalRoutes = new Hono();

function throwProposalStale(ref: ProposalReference): never {
  throw new HttpError(
    409,
    "PROPOSAL_STALE",
    `提案引用对象已变化或不存在: kind=${ref.kind} id=${ref.id}（请重新生成提案）`,
  );
}

function assertReferenceFresh(project: ProjectContext, tree: OutlineFileTree, ref: ProposalReference): void {
  switch (ref.kind) {
    case "entity": {
      const row = getEntity(project.db, ref.id);
      if (row === null || row.updated_at !== ref.updated_at) throwProposalStale(ref);
      return;
    }
    case "relation": {
      const row = getRelation(project.db, ref.id, project.root);
      if (row === null || row.updated_at !== ref.updated_at) throwProposalStale(ref);
      return;
    }
    case "delta": {
      const row = getDeltaRow(project.db, ref.id);
      if (row === null || row.updated_at !== ref.updated_at) throwProposalStale(ref);
      return;
    }
    case "outline_node": {
      const node = findOutlineNode(tree, ref.id);
      if (!isVisibleNode(node)) {
        throwProposalStale(ref);
      }
      if (ref.check !== "exists" && node.updated_at !== ref.updated_at) {
        throwProposalStale(ref);
      }
      return;
    }
    default: {
      const exhaustive: never = ref.kind;
      throw new HttpError(500, "INTERNAL_ERROR", `未知提案引用类型: ${String(exhaustive)}`);
    }
  }
}

function resolveProposal(proposalId: string, projectId: string): Proposal {
  const proposal = defaultProposalStore.get(proposalId, projectId);
  if (proposal !== null) return proposal;
  if (defaultProposalStore.peek(proposalId) !== null) {
    throw new HttpError(409, "PROPOSAL_PROJECT_MISMATCH", `提案所属项目与当前项目不一致: ${proposalId}`);
  }
  throw new HttpError(404, "PROPOSAL_NOT_FOUND", `提案不存在或已过期: ${proposalId}`);
}

proposalRoutes.post("/:proposalId/confirm", (c) => {
  const project = requireCurrentProject();
  const proposal = resolveProposal(c.req.param("proposalId"), project.config.id);
  try {
    const tree = readOutlineFile(project.root);
    for (const ref of proposal.references) {
      assertReferenceFresh(project, tree, ref);
    }
    let result: unknown;
    try {
      result = executeProposal(
        { db: project.db, outlineDir: project.root, projectId: project.config.id },
        proposal,
      );
    } catch (err) {
      throw new HttpError(500, "INTERNAL_ERROR", err instanceof Error ? err.message : "提案执行失败");
    }
    return okParsed(c, proposalConfirmResSchema, { confirmed: true, result }, "proposal confirm");
  } finally {
    defaultProposalStore.remove(proposal.proposal_id);
  }
});

proposalRoutes.post("/:proposalId/reject", (c) => {
  const project = requireCurrentProject();
  const proposal = resolveProposal(c.req.param("proposalId"), project.config.id);
  defaultProposalStore.remove(proposal.proposal_id);
  return okParsed(c, proposalRejectResSchema, { rejected: true }, "proposal reject");
});
