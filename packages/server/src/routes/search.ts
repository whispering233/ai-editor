// 检索路由（GET /api/v1/search）：**只读、无副作用、可重放**；唯一消费点 = 客户端命令面板。
//
// 契约 = `docs/api/170-api-search.md`；编排与实体分档见 `../search.ts`。
// 工作区守卫在挂载表（`mounts.ts`，`kind: "novel"`）——练习工作区由 `requireKind` 直接 400。
import { Hono } from "hono";
import { searchQuerySchema, searchResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseQuery } from "../json-body.js";
import { okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";
import { searchNovel } from "../search.js";

/** 检索路由（挂载于 /api/v1/search，`mounts.ts`） */
export const searchRoutes = new Hono();

// GET /api/v1/search —— 章正文 + 实体名称两组（大纲结构命中在客户端本地）
searchRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const { q, limit } = parseQuery(c, searchQuerySchema);
  const payload = searchNovel({ db: project.db, root: project.root, projectId: project.config.id }, q, limit);
  return okParsed(c, searchResSchema, payload, "GET /search");
});
