// 检索编排（GET /api/v1/search）：正文组直接转发 tools 的 `runSearchManuscript`；
// 实体组按 shared `ENTITY_TYPES` 循环 `runSearchEntities`，再由本文件的纯函数合并分档。
//
// 契约 = `docs/api/170-api-search.md`；纯函数单测 = `search.test.ts`。
// 为什么编排不写在路由里：路由只做「取项目 + 校验 + okParsed 自检」，查询口径与排序必须可单测。
import type { Db } from "@whispering233/ai-editor-db";
import { ENTITY_TYPES } from "@whispering233/ai-editor-shared";
import type { EntitySummary, SearchRes } from "@whispering233/ai-editor-shared";
import { runSearchEntities, runSearchManuscript, type ToolContext } from "@whispering233/ai-editor-tools";

/** 检索所需的最小项目上下文（不持单例；路由负责取当前项目） */
export interface SearchSource {
  db: Db;
  /** 项目根目录（`outline.json` 所在目录） */
  root: string;
  projectId: string;
}

/**
 * 名称分档：0 全等 / 1 前缀 / 2 包含。
 * **两侧都 `toLowerCase()`**：SQLite `LIKE` 对 ASCII 大小写不敏感，JS 侧必须同口径，
 * 否则「ALICE 命中、alice 排到包含档」这类排序会随大小写漂移。
 */
export function entityMatchRank(name: string, query: string): 0 | 1 | 2 {
  const normalizedName = name.toLowerCase();
  const normalizedQuery = query.toLowerCase();
  if (normalizedName === normalizedQuery) return 0;
  if (normalizedName.startsWith(normalizedQuery)) return 1;
  return 2;
}

/**
 * 合并七类命中：分档 → `updatedAt` 降序 → 名称码元比较（**不用 `localeCompare`**：
 * Windows 与 CI 的 ICU 不同）→ 截前 `limit` 条。纯函数，不修改入参。
 */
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

/** 端点数据（只读；`q` 已 trim，`limit` 已校验） */
export function searchNovel(source: SearchSource, query: string, limit: number): SearchRes {
  const ctx: ToolContext = { db: source.db, outlineDir: source.root, projectId: source.projectId };

  // 正文组：工具内部按 `MAX_MANUSCRIPT_SEARCH_HITS` 分页；这里只把本组上限再叠一层。
  // 常量关系（`SEARCH_LIMIT_MAX <= MAX_MANUSCRIPT_SEARCH_HITS`）由 `search.test.ts` 断言。
  const chapters = runSearchManuscript(ctx, { query, offset: 0 });
  const chapterItems = chapters.items.slice(0, limit);

  // 实体组：工具没有跨类型查询（`type` 必填），按 7 类各取一页后合并分档。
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
