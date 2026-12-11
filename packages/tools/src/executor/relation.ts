// 执行类工具：关系（`add_relation` / `remove_relation`）。端点类型已由提案层派生到 args，此处透传 db `createRelation`（判重 `RELATION_EXISTS` 与端点存在性归 db 层）；**metadata 直写 db 绕过 REST，故在此过 shared `normalizeRelationMetadata`**（与 POST / PUT 同一实现）。重复确认同一提案 → `RELATION_EXISTS` 抛错（幂等只保证 hook 复合写）。
// **伏笔关系源端仅章**：executor 绕过 REST 校验，此处用 `requireChapterNode` 再拦一道（plants / advances / resolves 无条件要求源端为章，实体反向组合同样拒）。`remove_relation` = **物理删**（不置 `deleted_at`、不进回收站），0 行影响 → 抛错。

import { createRelation, deleteRelation } from "@whispering233/ai-editor-db";
import { HOOK_RELATION_TYPES, normalizeRelationMetadata } from "@whispering233/ai-editor-shared";
import { requireChapterNode } from "../proposal/types.js";
import { optionalRecord, requireString, type ExecutorFn } from "./types.js";

/** add_relation（add_relation(source, target, type) → id） */
export const executeAddRelation: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const sourceType = requireString(args, "source_type");
  const sourceId = requireString(args, "source_id");
  const relationType = requireString(args, "relation_type");
 // 伏笔关系源端仅章：executor 直写 db 绕过 REST 校验，故此处再拦一道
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

/** remove_relation（remove_relation(id) → void；物理删） */
export const executeRemoveRelation: ExecutorFn = (ctx, proposal) => {
  const relationId = requireString(proposal.args, "relation_id");
  const changes = deleteRelation(ctx.db, relationId);
  if (changes === 0) {
    throw new Error(`关系不存在: ${relationId}`);
  }
  return { id: relationId, deleted: true };
};
