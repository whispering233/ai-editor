// 小说分析路由（POST /api/v1/analysis/text）：**只读、无副作用、无分页、无写入口**
//
// 契约单一来源：docs/api/150-api-analysis.md；口径见 docs/design/80-text-analysis.md。
// 形态是只读 POST 的唯一原因：入参里有自定义词表（数组），放进 URL 长度与转义都不可控；
// 语义仍是纯查询（无副作用、可重放、结果只取决于当前书 + 入参）。body 全可选，空 body = 全缺省。
//
// 数据源 = outline.json 未软删章 ∩ document_records.content_text，词典 = entities（character / setting / location）。
// 每次请求现算：不落库、不缓存、不建派生列（实测 157 万字 / 1000 章 ≈ 264ms）。
import { Hono } from "hono";
import { listDocumentTexts, listEntityNames, readOutlineFile } from "@whispering233/ai-editor-db";
import { orderVisibleChapters } from "@whispering233/ai-editor-shared";
import type { EntityType } from "@whispering233/ai-editor-shared";
import { textAnalysisReqSchema, textAnalysisResSchema } from "@whispering233/ai-editor-shared/schemas";
import { analyzeChapterTexts } from "../analysis/aggregate.js";
import { buildEntityDictionary } from "../analysis/dictionary.js";
import { resolveAnalysisOptions } from "../analysis/options.js";
import { parseJsonBody } from "../json-body.js";
import { okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";

/** 词典来源的实体类型：hook / event / timepoint / reference 不进词典（事件名是整句、时间点是日期） */
const DICTIONARY_ENTITY_TYPES: readonly EntityType[] = ["character", "setting", "location"];

/** 小说分析路由（挂载于 /api/v1/analysis，index.ts） */
export const analysisRoutes = new Hono();

// POST /api/v1/analysis/text —— 当前小说的全书文本统计快照（空库 → 0 / 空数组，仍是 200）
analysisRoutes.post("/text", async (c) => {
  const project = requireCurrentProject();
  // 越界 / 多余键 / 旧 camelCase 键名 → ZodError → 400 VALIDATION_ERROR（服务端只校验不夹逼）
  const body = await parseJsonBody(c, textAnalysisReqSchema, { emptyAs: "object" });

  const visibleChapterIdsSet = new Set(orderVisibleChapters(readOutlineFile(project.root)));
  // 章范围与正文取交：document_records 无 deleted_at，软删章的行仍在表里；空正文章不计入 chapters / chars
  const texts = listDocumentTexts(project.db, "chapter")
    .filter((row) => visibleChapterIdsSet.has(row.ownerId))
    .map((row) => row.contentText)
    .filter((text) => text.trim() !== "");

  const dictionary = buildEntityDictionary(
    listEntityNames(project.db, DICTIONARY_ENTITY_TYPES).map((row) => ({
      name: row.name,
      alias: row.alias ?? undefined,
    })),
  );

  return okParsed(
    c,
    textAnalysisResSchema,
    analyzeChapterTexts(texts, dictionary, resolveAnalysisOptions(body)),
    "POST /analysis/text",
  );
});
