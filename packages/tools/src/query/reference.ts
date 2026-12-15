import { getDocumentTexts, listEntities, searchReferenceIds } from "@whispering233/ai-editor-db";
import { MAX_ENTITY_LIST_LIMIT } from "@whispering233/ai-editor-shared";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { snippetText } from "../executor/types.js";
import type { SearchReferencesArgs } from "../schemas/index.js";

export const REFERENCE_SNIPPET_WINDOW_CHARS = 40;

export interface ReferenceSearchHit extends EntitySummary {
  snippet?: string;
}

export interface SearchReferencesResult {
  items: ReferenceSearchHit[];
  total: number;
}

export function runSearchReferences(ctx: ToolContext, args: SearchReferencesArgs): SearchReferencesResult {
  const filters = args.tags !== undefined ? { tags: args.tags } : undefined;
  const named = listEntities(ctx.db, { type: "reference", q: args.query, filters, limit: MAX_ENTITY_LIST_LIMIT });
  const items: ReferenceSearchHit[] = [...named.items];
  if (args.body === true) {
    const bodyHits = new Set(searchReferenceIds(ctx.db, args.query));
    if (bodyHits.size > 0) {
      const namedIds = new Set(named.items.map((item) => item.id));
      for (const item of listEntities(ctx.db, { type: "reference", filters, limit: MAX_ENTITY_LIST_LIMIT }).items) {
        if (bodyHits.has(item.id) && !namedIds.has(item.id)) items.push(item);
      }
      const texts = getDocumentTexts(ctx.db, "reference", [...bodyHits]);
      for (const item of items) {
        if (bodyHits.has(item.id)) {
          item.snippet = snippetText(texts.get(item.id) ?? "", args.query, REFERENCE_SNIPPET_WINDOW_CHARS);
        }
      }
    }
  }
  const filtered = args.type === undefined ? items : items.filter((row) => row.summary?.type === args.type);
  return { items: filtered, total: args.body === true || args.type !== undefined ? filtered.length : named.total };
}
