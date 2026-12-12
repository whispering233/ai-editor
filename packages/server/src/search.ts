import type { Db } from "@whispering233/ai-editor-db";
import { ENTITY_TYPES } from "@whispering233/ai-editor-shared";
import type { EntitySummary, SearchRes } from "@whispering233/ai-editor-shared";
import { runSearchEntities, runSearchManuscript, type ToolContext } from "@whispering233/ai-editor-tools";

export interface SearchSource {
  db: Db;
  root: string;
  projectId: string;
}

export function entityMatchRank(name: string, query: string): 0 | 1 | 2 {
  const normalizedName = name.toLowerCase();
  const normalizedQuery = query.toLowerCase();
  if (normalizedName === normalizedQuery) return 0;
  if (normalizedName.startsWith(normalizedQuery)) return 1;
  return 2;
}

export function mergeEntityHits(hits: readonly EntitySummary[], query: string, limit: number): EntitySummary[] {
  return [...hits]
    .sort((a, b) => {
      const rank = entityMatchRank(a.name, query) - entityMatchRank(b.name, query);
      if (rank !== 0) return rank;
      if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    })
    .slice(0, limit);
}

export function searchNovel(source: SearchSource, query: string, limit: number): SearchRes {
  const ctx: ToolContext = { db: source.db, outlineDir: source.root, projectId: source.projectId };

  const chapters = runSearchManuscript(ctx, { query, offset: 0 });
  const chapterItems = chapters.items.slice(0, limit);

  const entityHits: EntitySummary[] = [];
  let entityTotal = 0;
  for (const type of ENTITY_TYPES) {
    const page = runSearchEntities(ctx, { type, query, offset: 0 });
    entityHits.push(...page.items);
    entityTotal += page.total;
  }
  const merged = mergeEntityHits(entityHits, query, limit);

  return {
    q: query,
    chapters: {
      items: chapterItems.map((item) => ({
        chapterId: item.chapterId,
        title: item.title,
        chapterNumber: item.chapterNumber,
        snippet: item.snippet,
      })),
      total: chapters.total,
      truncated: chapters.total > chapterItems.length,
    },
    entities: {
      items: merged.map((item) => ({ type: item.type, id: item.id, name: item.name })),
      total: entityTotal,
      truncated: entityTotal > merged.length,
    },
  };
}
