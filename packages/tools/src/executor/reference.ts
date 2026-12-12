import { DEFAULT_REFERENCE_TYPE, blocksToPlainMd, plainTextToParagraphBlocks } from "@whispering233/ai-editor-shared";
import { nowIso, upsertDocument, withTransaction } from "@whispering233/ai-editor-db";
import type { ExecutorResult, ExecutorFn } from "./types.js";
import { requireRecord, requireString } from "./types.js";
import { executeCreateEntity } from "./entity.js";

function splitContent(data: Record<string, unknown>): { content: string | null; rest: Record<string, unknown> } {
  const raw = data.content;
  const rest = { ...data };
  delete rest.content;
  if (raw === undefined) return { content: null, rest };
  if (typeof raw !== "string") {
    throw new Error("执行参数缺失或非法: data.content");
  }
  return { content: raw, rest };
}

export const executeCreateReference: ExecutorFn = (ctx, proposal): ExecutorResult => {
  const args = proposal.args;
  const name = requireString(args, "name");
  const data = requireRecord(args, "data") as Record<string, unknown>;
  const { content, rest } = splitContent(data);
  const now = nowIso();
  return withTransaction(ctx.db, () => {
    const created = executeCreateEntity(ctx, {
      ...proposal,
      args: {
        type: "reference",
        name,
        data: { ...rest, type: rest.type ?? DEFAULT_REFERENCE_TYPE },
      },
    });
    if (content !== null) {
      const blocks = plainTextToParagraphBlocks(content);
      upsertDocument(ctx.db, {
        ownerKind: "reference",
        ownerId: requireString(created, "id"),
        content: JSON.stringify(blocks),
        contentText: blocksToPlainMd(blocks),
        now,
      });
    }
    return created;
  });
};
