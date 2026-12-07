// 作品体检路由（2026-12）：GET /api/v1/diagnostics/health（小说工作区专属**只读**端点）
//
// 契约单一来源：docs/api/180-api-diagnostics.md；规则与边界见 docs/design/85-diagnostics.md。
// 本组只有读端点：无参数、无分页、不落库、不缓存；工作区守卫由 mounts.ts 挂 requireKind("novel")。
import { Hono } from "hono";
import { diagnosticsHealthResSchema } from "@whispering233/ai-editor-shared/schemas";
import { okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";
import { buildDiagnosticsHealth } from "../diagnostics/health.js";

/** 作品体检路由（挂载于 /api/v1/diagnostics） */
export const diagnosticsRoutes = new Hono();

// GET /api/v1/diagnostics/health —— 当前书的全部规则命中（空书也是 200 + 空数组）
diagnosticsRoutes.get("/health", (c) => {
  const project = requireCurrentProject();
  return okParsed(c, diagnosticsHealthResSchema, buildDiagnosticsHealth(project), "diagnostics health");
});
