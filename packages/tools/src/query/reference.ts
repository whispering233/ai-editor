import { getDocumentTexts, listEntities, searchReferenceIds } from "@whispering233/ai-editor-db";
import { MAX_ENTITY_LIST_LIMIT } from "@whispering233/ai-editor-shared";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import type { SearchReferencesArgs } from "../schemas/index.js";

export const REFERENCE_SNIPPET_WINDOW_CHARS = 40;

export interface ReferenceSearchHit extends EntitySummary {
  snippet?: string;
}

export interface SearchReferencesResult {
  items: ReferenceSearchHit[];
  total: number;
}

function makeSnippet(text: string, query: string): string {
  const at = Math.max(0, text.toLowerCase().indexOf(query.toLowerCase()));
  const start = Math.max(0, at - REFERENCE_SNIPPET_WINDOW_CHARS);
  const end = Math.min(text.length, at + query.length + REFERENCE_SNIPPET_WINDOW_CHARS);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

export function runSearchReferences(ctx: ToolContext, args: SearchReferencesArgs): SearchReferencesResult {
  const filters = args.tags !== undefined ? { tags: args.tags } : undefined;
  const named = listEntities(ctx.db, { type: "reference", q: args.query, filters, limit: MAX_ENTITY_LIST_LIMIT });
  const applyType = (items: ReferenceSearchHit[]): ReferenceSearchHit[] =>
    args.type === undefined ? items : items.filter((row) => row.summary?.type === args.type);

  if (args.body !== true) {
    const filtered = applyType(named.items);
    return { items: filtered, total: args.type === undefined ? named.total : filtered.length };
  }

  const bodyHits = new Set(searchReferenceIds(ctx.db, args.query));
  const items: ReferenceSearchHit[] = [...named.items];
  if (bodyHits.size > 0) {
    const namedIds = new Set(named.items.map((item) => item.id));
    for (const item of listEntities(ctx.db, { type: "reference", filters, limit: MAX_ENTITY_LIST_LIMIT }).items) {
      if (bodyHits.has(item.id) && !namedIds.has(item.id)) items.push(item);
    }
    const texts = getDocumentTexts(ctx.db, "reference", [...bodyHits]);
    for (const item of items) {
      if (!bodyHits.has(item.id)) continue;
      item.snippet = makeSnippet(texts.get(item.id) ?? "", args.query);
    }
  }
  const filtered = applyType(items);
  return { items: filtered, total: filtered.length };
}