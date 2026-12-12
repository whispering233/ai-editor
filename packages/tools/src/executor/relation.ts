import { createRelation, deleteRelation } from "@whispering233/ai-editor-db";
import { HOOK_RELATION_TYPES, normalizeRelationMetadata } from "@whispering233/ai-editor-shared";
import { requireChapterNode } from "../proposal/types.js";
import { optionalRecord, requireString, type ExecutorFn } from "./types.js";

export const executeAddRelation: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const sourceType = requireString(args, "source_type");
  const sourceId = requireString(args, "source_id");
  const relationType = requireString(args, "relation_type");
  if ((HOOK_RELATION_TYPES as readonly string[]).includes(relationType)) {
    if (sourceType !== "outline_node") {
      throw new Error(`伏笔关系（${relationType}）的源端须为章大纲节点，当前为 ${sourceType}: ${sourceId}`);
    }
    requireChapterNode(ctx, sourceId);
  }
  const metadata = optionalRecord(args, "metadata");
  const row = createRelation(
    ctx.db,
    {
      sourceType,
      sourceId,
      targetType: requireString(args, "target_type"),
      targetId: requireString(args, "target_id"),
      relationType,
      ...(metadata === undefined ? {} : { metadata: normalizeRelationMetadata(metadata) }),
    },
    ctx.outlineDir,
  );
  return { id: row.id };
};

export const executeRemoveRelation: ExecutorFn = (ctx, proposal) => {
  const relationId = requireString(proposal.args, "relation_id");
  const changes = deleteRelation(ctx.db, relationId);
  if (changes === 0) {
    throw new Error(`关系不存在: ${relationId}`);
  }
  return { id: relationId, deleted: true };
};
