import { getDocument, getEntity as dbGetEntity, getEntitySummaryStats, listEntities } from "@whispering233/ai-editor-db";
import { MAX_ENTITY_LIST_LIMIT, mapRowToEntity } from "@whispering233/ai-editor-shared";
import type { Entity } from "@whispering233/ai-editor-shared";
import type { EntityListResult, EntitySummaryStats } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import type { GetEntityArgs, GetEntitySummaryArgs, SearchEntitiesArgs } from "../schemas/index.js";

export interface GetEntityResult extends Entity {
  content?: string;
}

export function runGetEntity(ctx: ToolContext, args: GetEntityArgs): GetEntityResult | null {
  const row = dbGetEntity(ctx.db, args.id);
  if (row === null || row.type !== args.type) return null;
  const entity = mapRowToEntity(row);
  if (row.type !== "reference") return entity;
  return { ...entity, content: getDocument(ctx.db, "reference", row.id)?.content_text ?? "" };
}

export interface SearchEntitiesResult extends EntityListResult {
  truncated?: boolean;
  next_offset?: number;
}

export function runSearchEntities(ctx: ToolContext, args: SearchEntitiesArgs): SearchEntitiesResult {
  const offset = args.offset ?? 0;
  const result = listEntities(ctx.db, {
    type: args.type,
    q: args.query,
    filters: args.filters,
    limit: MAX_ENTITY_LIST_LIMIT,
    offset,
  });
  const nextOffset = offset + result.items.length;
  return nextOffset < result.total ? { ...result, truncated: true, next_offset: nextOffset } : result;
}

export function runGetEntitySummary(ctx: ToolContext, args: GetEntitySummaryArgs): EntitySummaryStats {
  return getEntitySummaryStats(ctx.db, args.type);
}
