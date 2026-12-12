import { insertDelta } from "@whispering233/ai-editor-db";
import type { DeltaChange } from "@whispering233/ai-editor-shared";
import { assertFactFieldsSetOnly, assertRemovedCharacterFields } from "../proposal/delta.js";
import { requireChapterNode } from "../proposal/types.js";
import { requireArray, requireString, type ExecutorFn } from "./types.js";

export const executeAddDelta: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const nodeId = requireString(args, "node_id");
  const targetType = requireString(args, "target_type");
  const changes = requireArray(args, "changes") as DeltaChange[];
  requireChapterNode(ctx, nodeId, "变更记录锚点");
  assertFactFieldsSetOnly(targetType, changes);
  assertRemovedCharacterFields(targetType, changes);
  const row = insertDelta(ctx.db, {
    nodeId,
    targetType,
    targetId: requireString(args, "target_id"),
    changes,
    description: proposal.summary,
  });
  return { id: row.id };
};
