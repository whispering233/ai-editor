// 查询类工具：关系侧实现（query_relationships）。db `listRelations` 已实现全部语义：关系自身软删过滤（SQL）、**端点软删可见性校验**（`buildEndpointContext`）、name 联表填充、depth ≥ 2 的 k 跳 BFS（防环、多起点）——工具层只做参数映射透传，无额外过滤，无原生 SQL。

import { listRelations } from "@whispering233/ai-editor-db";
import type { RelationQueryResult } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import type { QueryRelationshipsArgs } from "../schemas/index.js";

/** 关系图子图（query_relationships → [{source,target,type,metadata}] 简写；实际透传 db 的 RelationQueryResult 完整形态：relations: RelationRecord[]（含 sourceName/targetName 联表名）
 * + depth>=2 时 paths: RelationPath[]）。参数映射：snake_case 工具参数 → db 层 camelCase RelationQuery（字段一一对应）；depth 1=紧邻 / 2=k跳 / 3=全量。 */
export function runQueryRelationships(ctx: ToolContext, args: QueryRelationshipsArgs): RelationQueryResult {
  return listRelations(
    ctx.db,
    {
      sourceType: args.source_type,
      sourceId: args.source_id,
      targetType: args.target_type,
      targetId: args.target_id,
      relationType: args.relation_type,
    },
    args.depth,
    ctx.outlineDir,
  );
}
