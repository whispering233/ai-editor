import { Hono } from "hono";
import { listExpectedHooks, listHooksWrittenUnresolved, listWritingStats } from "@whispering233/ai-editor-db";
import type { WritingStatsRes } from "@whispering233/ai-editor-shared";
import { diagnosticsHealthResSchema, hookExpectedResSchema, hookWrittenUnresolvedResSchema, searchQuerySchema, searchResSchema, writingStatsResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseQuery } from "../json-body.js";
import { okParsed, validationError } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";
import { searchNovel } from "../search.js";
import { buildDiagnosticsHealth } from "../diagnostics/health.js";
import { localDateKey } from "../local-date.js";

export const hookRoutes = new Hono();

hookRoutes.get("/expected", (c) => {
  const nodeId = c.req.query("node_id");
  if (nodeId === undefined || nodeId === "") {
    throw validationError("缺少 node_id");
  }
  const project = requireCurrentProject();
  return okParsed(c, hookExpectedResSchema, { items: listExpectedHooks(project.db, nodeId) }, "expected hooks");
});

hookRoutes.get("/written-unresolved", (c) => {
  const project = requireCurrentProject();
  return okParsed(c, hookWrittenUnresolvedResSchema, { items: listHooksWrittenUnresolved(project.db, project.root) }, "written unresolved hooks");
});

export const searchRoutes = new Hono();

searchRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const { q, limit } = parseQuery(c, searchQuerySchema);
  const payload = searchNovel({ db: project.db, root: project.root, projectId: project.config.id }, q, limit);
  return okParsed(c, searchResSchema, payload, "GET /search");
});

export const diagnosticsRoutes = new Hono();

diagnosticsRoutes.get("/health", (c) => {
  const project = requireCurrentProject();
  return okParsed(c, diagnosticsHealthResSchema, buildDiagnosticsHealth(project), "diagnostics health");
});

export const writingStatsRoutes = new Hono();

writingStatsRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const days = listWritingStats(project.db);
  const body: WritingStatsRes = {
    today: localDateKey(),
    totalChars: days.reduce((sum, day) => sum + day.chars, 0),
    totalDays: days.length,
    days,
  };
  return okParsed(c, writingStatsResSchema, body, "writing stats");
});
