import { Hono } from "hono";
import { listDocumentTexts, listEntityNames, readOutlineFile } from "@whispering233/ai-editor-db";
import { buildEntityDictionary, DICTIONARY_ENTITY_TYPES, orderVisibleChapters } from "@whispering233/ai-editor-shared";
import { textAnalysisReqSchema, textAnalysisResSchema } from "@whispering233/ai-editor-shared/schemas";
import { analyzeChapterTexts } from "../analysis/aggregate.js";
import { resolveAnalysisOptions } from "../analysis/options.js";
import { parseJsonBody } from "../json-body.js";
import { okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";

export const analysisRoutes = new Hono();

analysisRoutes.post("/text", async (c) => {
  const project = requireCurrentProject();
  const body = await parseJsonBody(c, textAnalysisReqSchema, { emptyAs: "object" });

  const visibleChapterIdsSet = new Set(orderVisibleChapters(readOutlineFile(project.root)));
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
