import { Hono } from "hono";
import { searchQuerySchema, searchResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseQuery } from "../json-body.js";
import { okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";
import { searchNovel } from "../search.js";

export const searchRoutes = new Hono();

searchRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const { q, limit } = parseQuery(c, searchQuerySchema);
  const payload = searchNovel({ db: project.db, root: project.root, projectId: project.config.id }, q, limit);
  return okParsed(c, searchResSchema, payload, "GET /search");
});
