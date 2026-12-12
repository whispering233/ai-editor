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

export const contextRoutes = new Hono();

function parseSessionType(raw: string | undefined): ContextSessionType {
  const found = CONTEXT_SESSION_TYPES.find((type) => type === raw);
  if (found === undefined) {
    throw new HttpError(400, "VALIDATION_ERROR", `未知的会话类型: ${raw ?? ""}（只认 ${CONTEXT_SESSION_TYPES.join(" / ")}）`);
  }
  return found;
}

async function openSession(root: string, type: ContextSessionType, sessionId: string) {
  const opened = await readProjectSession(root, sessionId, type);
  if (opened === null) {
    throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${sessionId}`);
  }
  return opened;
}

contextRoutes.get("/sessions", async (c) => {
  const project = requireCurrentProject();
  const summariesOf = async (type: ContextSessionType) => {
    const sessions = await listProjectSessions(project.root, type);
    return Promise.all(
      sessions.map(async (info) => ({
        id: info.id,
        name: info.name,
        ...(await sessionSummaryFields(project.root, type, info)),
        createdAt: info.created.toISOString(),
        updatedAt: info.modified.toISOString(),
      })),
    );
  };
  const groups = await Promise.all(CONTEXT_SESSION_TYPES.map(async (type) => [type, await summariesOf(type)] as const));
  return okParsed(c, contextSessionsResSchema, Object.fromEntries(groups), "context sessions");
});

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

contextRoutes.get("/sessions/:type/:id", async (c) => {
  const project = requireCurrentProject();
  const type = parseSessionType(c.req.param("type"));
  const opened = await openSession(project.root, type, c.req.param("id"));
  const report = buildContextReport({ type, info: opened.info, entries: opened.entries });
  return okParsed(c, contextReportResSchema, report, "context report");
});
