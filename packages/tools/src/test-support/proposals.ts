import type { ToolContext } from "../context.js";
import { buildProposal } from "../proposal/types.js";

export interface ProposalFixture {
  readonly ctx: ToolContext;
}

export function proposalFactory(fixture: ProposalFixture, summaryPrefix = "测试摘要") {
  return (type: string, args: Record<string, unknown>, summary?: string) =>
    buildProposal(fixture.ctx, type, args, [], summary ?? `${summaryPrefix} ${type}`);
}
