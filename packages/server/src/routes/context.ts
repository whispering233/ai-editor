// 上下文报告路由（GET /api/v1/context/...）：**只读、无副作用、不调 LLM、不落库、不缓存**
//
// 契约单一来源：docs/api/160-api-context.md；口径与边界见 docs/design/20-context.md §2.2。
// 数据源全部来自 agent 包（会话投影 + 报告纯函数），本文件只做 **路由 / 校验 / 错误映射**：
// - 会话类型进路径（`chat` | `deduction`）：短 uuid 跨目录不保证唯一，禁止「扫两个目录取第一个」；
// - 会话 id 是不透明值，路径只经磁盘发现解析（`listProjectSessions` → `readProjectSession`）；
// - 报告与全文都经 `okParsed` 自检（响应不符合 shared 契约 = 我们的 bug，转 500）。
import { Hono } from "hono";
import {
  buildContextReport,
  listProjectSessions,
  readProjectSession,
  renderContextText,
  sessionSummaryFields,
} from "@whispering233/ai-editor-agent";
import { CONTEXT_SESSION_TYPES, type ContextSessionType } from "@whispering233/ai-editor-shared";
import {
  contextReportResSchema,
  contextSessionsResSchema,
  contextTextQuerySchema,
  contextTextResSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { parseQuery } from "../json-body.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";

/** 上下文报告路由（挂载于 /api/v1/context，见 mounts.ts；通用组，不按工作区类型收窄） */
export const contextRoutes = new Hono();

function parseSessionType(raw: string | undefined): ContextSessionType {
  const found = CONTEXT_SESSION_TYPES.find((type) => type === raw);
  if (found === undefined) {
    throw new HttpError(400, "VALIDATION_ERROR", `未知的会话类型: ${raw ?? ""}（只认 ${CONTEXT_SESSION_TYPES.join(" / ")}）`);
  }
  return found;
}

/** 按类型打开会话；未命中 / 文件损坏 → 404（不给 500） */
async function openSession(root: string, type: ContextSessionType, sessionId: string) {
  const opened = await readProjectSession(root, sessionId, type);
  if (opened === null) {
    throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${sessionId}`);
  }
  return opened;
}

// GET /api/v1/context/sessions —— 会话清单（分组集从 shared `CONTEXT_SESSION_TYPES` 派生，不手写类型数组）
contextRoutes.get("/sessions", async (c) => {
  const project = requireCurrentProject();
  const summariesOf = async (type: ContextSessionType) => {
    const sessions = await listProjectSessions(project.root, type);
    return Promise.all(
      sessions.map(async (info) => ({
        id: info.id,
        name: info.name, // 普通 chat / 推演 / 补全会话没有 `session_info` 名字 ⇒ undefined 被 JSON 丢掉
        ...(await sessionSummaryFields(project.root, type, info.id)),
        createdAt: info.created.toISOString(),
        updatedAt: info.modified.toISOString(),
      })),
    );
  };
  const groups = await Promise.all(CONTEXT_SESSION_TYPES.map(async (type) => [type, await summariesOf(type)] as const));
  return okParsed(c, contextSessionsResSchema, Object.fromEntries(groups), "context sessions");
});

// GET /api/v1/context/sessions/:type/:id/text —— 按需全文（列表只给字数与预览）
// 注册在 `:type/:id` 之前：更长的路径先匹配，避免将来加参数时被短模式吃掉。
contextRoutes.get("/sessions/:type/:id/text", async (c) => {
  const project = requireCurrentProject();
  const type = parseSessionType(c.req.param("type"));
  const query = parseQuery(c, contextTextQuerySchema);
  const opened = await openSession(project.root, type, c.req.param("id"));

  const text = renderContextText(opened.entries, query);
  if (text === null) {
    throw new HttpError(
      404,
      "NOT_FOUND",
      `该会话里没有这段内容: kind=${query.kind} name=${query.name ?? "-"} key=${query.key ?? "-"}`,
    );
  }
  return okParsed(c, contextTextResSchema, text, "context text");
});

// GET /api/v1/context/sessions/:type/:id —— 会话上下文组成报告（元数据 + 字数 + 预览）
contextRoutes.get("/sessions/:type/:id", async (c) => {
  const project = requireCurrentProject();
  const type = parseSessionType(c.req.param("type"));
  const opened = await openSession(project.root, type, c.req.param("id"));
  const report = buildContextReport({ type, info: opened.info, entries: opened.entries });
  return okParsed(c, contextReportResSchema, report, "context report");
});
