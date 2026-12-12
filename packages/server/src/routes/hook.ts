import { Hono } from "hono";
import { listExpectedHooks, listHooksWrittenUnresolved } from "@whispering233/ai-editor-db";
import { HttpError, ok } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";

export const hookRoutes = new Hono();

hookRoutes.get("/expected", (c) => {
  const nodeId = c.req.query("node_id");
  if (nodeId === undefined || nodeId === "") {
    throw new HttpError(400, "VALIDATION_ERROR", "缺少 node_id");
  }
  const project = requireCurrentProject();
  return c.json(ok({ items: listExpectedHooks(project.db, nodeId) }));
});

hookRoutes.get("/written-unresolved", (c) => {
  const project = requireCurrentProject();
  return c.json(ok({ items: listHooksWrittenUnresolved(project.db, project.root) }));
});