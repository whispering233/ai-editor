import { Hono } from "hono";
import { diagnosticsHealthResSchema } from "@whispering233/ai-editor-shared/schemas";
import { okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";
import { buildDiagnosticsHealth } from "../diagnostics/health.js";

export const diagnosticsRoutes = new Hono();

diagnosticsRoutes.get("/health", (c) => {
  const project = requireCurrentProject();
  return okParsed(c, diagnosticsHealthResSchema, buildDiagnosticsHealth(project), "diagnostics health");
});
