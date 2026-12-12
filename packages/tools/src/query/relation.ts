import { listRelations } from "@whispering233/ai-editor-db";
import type { RelationQueryResult } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import type { QueryRelationshipsArgs } from "../schemas/index.js";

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
