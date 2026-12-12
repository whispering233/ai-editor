import { Hono } from "hono";
import { listExpectedHooks, listHooksWrittenUnresolved } from "@whispering233/ai-editor-db";
import { hookExpectedResSchema, hookWrittenUnresolvedResSchema } from "@whispering233/ai-editor-shared/schemas";
import { HttpError, okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";

export const hookRoutes = new Hono();

hookRoutes.get("/expected", (c) => {
  const nodeId = c.req.query("node_id");
  if (nodeId === undefined || nodeId === "") {
    throw new HttpError(400, "VALIDATION_ERROR", "缺少 node_id");
  }
  const project = requireCurrentProject();
  return okParsed(c, hookExpectedResSchema, { items: listExpectedHooks(project.db, nodeId) }, "expected hooks");
});

hookRoutes.get("/written-unresolved", (c) => {
  const project = requireCurrentProject();
  return okParsed(c, hookWrittenUnresolvedResSchema, { items: listHooksWrittenUnresolved(project.db, project.root) }, "written unresolved hooks");
});