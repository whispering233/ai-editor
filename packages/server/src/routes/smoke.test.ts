import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Hono } from "hono";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
  InMemoryCredentialStore,
} from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { createProjectRuntime, openProjectSessionManager } from "@whispering233/ai-editor-agent";
import type { RuntimeFactory } from "../chat-runtime.js";
import { okShared } from "../middleware/error.js";
import { initDebugConfig } from "../debug.js";
import { createTestApp, HOST_HEADERS, projectCycle, sandboxHome, tempDirs } from "../test-support/index.js";
import { projectRoutes } from "./project.js";
import { createChatRoutes } from "./chat.js";
import { deltaRoutes } from "./delta.js";
import { entityRoutes } from "./entity.js";
import { outlineRoutes } from "./outline.js";
import { proposalRoutes } from "./proposal.js";
import { relationRoutes } from "./relation.js";
import { settingsRoutes } from "./settings.js";
import { trashRoutes } from "./trash.js";

sandboxHome();
projectCycle();

function buildApp(chat: Hono): Hono {
  const app = createTestApp([
    { path: "/api/v1/settings", routes: settingsRoutes },
    { path: "/api/v1/entity", routes: entityRoutes },
    { path: "/api/v1/project", routes: projectRoutes },
    { path: "/api/v1/outline", routes: outlineRoutes },
    { path: "/api/v1/trash", routes: trashRoutes },
    { path: "/api/v1/relation", routes: relationRoutes },
    { path: "/api/v1/delta", routes: deltaRoutes },
    { path: "/api/v1/chat", routes: chat },
    { path: "/api/v1/proposal", routes: proposalRoutes },
  ]);
  app.get("/api/v1/health", (c) => c.json(okShared<{ status: "ok" }>({ status: "ok" })));
  return app;
}

async function createFauxChat(): Promise<{ factory: RuntimeFactory; faux: ReturnType<typeof fauxProvider> }> {
  const faux = fauxProvider({
    models: [{ id: "faux-1", name: "Faux 1", contextWindow: 128_000, maxTokens: 8192 }],
  });
  const credentials = new InMemoryCredentialStore();
  await credentials.modify(faux.provider.id, async () => ({ type: "api_key", key: "faux-key" }));
  const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: null, refreshOnCreate: false });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.refresh({ allowNetwork: false });
  const model = modelRuntime.getModel(faux.provider.id, "faux-1")!;
  const factory: RuntimeFactory = ({ target, sessionFile }) =>
    createProjectRuntime({
      projectRoot: target.root,
      kind: target.kind,
      toolContext: { db: target.db, outlineDir: target.root, projectId: target.projectId },
      modelRuntime,
      model,
      sessionManager: openProjectSessionManager(target.root, sessionFile),
    });
  return { factory, faux };
}

async function api(app: Hono, method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body === undefined ? HOST_HEADERS : { ...HOST_HEADERS, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

interface SseFrame {
  event: string;
  data: unknown;
}

function parseFrameData(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function parseSseFrame(raw: string): SseFrame | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) event = line.slice("event:".length).trim();
    else if (line.startsWith("data:")) {
      let value = line.slice("data:".length);
      if (value.startsWith(" ")) value = value.slice(1);
      dataLines.push(value);
    }
  }
  if (dataLines.length === 0) return null;
  const text = dataLines.join("\n");
  return { event, data: parseFrameData(text) };
}

async function readSseFrames(res: Response, timeoutMs = 5000): Promise<SseFrame[]> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const frames: SseFrame[] = [];
  let pending: Promise<{ done: boolean; value?: Uint8Array }> | null = null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    pending = reader.read();
    const remaining = deadline - Date.now();
    const timer = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), Math.max(remaining, 1)));
    const out = await Promise.race([pending, timer]);
    if (out === "timeout") break;
    if (out.done) break;
    buffer += decoder.decode(out.value as Uint8Array, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const frame = parseSseFrame(raw);
      if (frame) frames.push(frame);
    }
  }
  await reader.cancel().catch(() => {});
  await pending?.catch(() => {});
  return frames;
}

let originalKey: string | undefined;

beforeEach(() => {
  originalKey = process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  initDebugConfig(undefined);
});

afterEach(() => {
  initDebugConfig(undefined);
  if (originalKey !== undefined) process.env.DEEPSEEK_API_KEY = originalKey;
  else delete process.env.DEEPSEEK_API_KEY;
});

describe("端到端冒烟：建项目→大纲→实体→关系→Delta→回收站→伏笔→对话（真实 HTTP + tmp 项目 + 离线 faux LLM）", () => {
  it("完整链路 8 步走查全绿", async () => {
    const projectDir = tempDirs().make("smoke-");

    const { factory, faux } = await createFauxChat();
    faux.setResponses([
      fauxAssistantMessage([fauxText("让我看看大纲。"), fauxToolCall("get_outline", {})]),
      fauxAssistantMessage("大纲共一卷、一章、两场，结构完整。"),
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: factory }));

    const created = await api(app, "POST", "/api/v1/project/create", {
      path: projectDir,
      config: { name: "冒烟测试书" },
    });
    expect(created.status).toBe(200);
    expect(created.body.data.created).toBe(true);
    expect(created.body.data.id).toMatch(/^proj-/);
    expect(created.body.data.path).toBe(projectDir);
    const projectId = created.body.data.id;

    expect(existsSync(join(projectDir, "project.json"))).toBe(true);
    expect(existsSync(join(projectDir, "outline.json"))).toBe(true);
    expect(existsSync(join(projectDir, "data.db"))).toBe(true);

    const preOpen = await api(app, "GET", "/api/v1/project/config");
    expect(preOpen.status).toBe(409);
    expect(preOpen.body.error.code).toBe("NO_PROJECT_OPEN");

    const opened = await api(app, "POST", "/api/v1/project/open", { path: projectDir });
    expect(opened.status).toBe(200);
    expect(opened.body.data.id).toBe(projectId);
    expect(opened.body.data.name).toBe("冒烟测试书");
    expect(opened.body.data.config.schemaVersion).toBeTypeOf("number");

    const config = await api(app, "GET", "/api/v1/project/config");
    expect(config.status).toBe(200);
    expect(config.body.data.id).toBe(projectId);
    expect(config.body.data.name).toBe("冒烟测试书");
    expect(config.body.data.currentPosition).toBeNull();
    expect(config.body.data.schemaVersion).toBeTypeOf("number");

    const vol = await api(app, "POST", "/api/v1/outline", { type: "volume", title: "第一卷", parent_id: "root" });
    expect(vol.status).toBe(201);
    expect(vol.body.data.id).toMatch(/^vol-/);
    expect(vol.body.data.parentId).toBe("root");
    const volId = vol.body.data.id;

    const ch = await api(app, "POST", "/api/v1/outline", { type: "chapter", title: "第一章", parent_id: volId });
    expect(ch.status).toBe(201);
    expect(ch.body.data.id).toMatch(/^ch-/);
    expect(ch.body.data.parentId).toBe(volId);
    const chId = ch.body.data.id;

    const sc1 = await api(app, "POST", "/api/v1/outline", { type: "scene", title: "夜访雾城", parent_id: chId });
    expect(sc1.status).toBe(201);
    expect(sc1.body.data.id).toMatch(/^sc-/);
    const sc1Id = sc1.body.data.id;

    const sc2 = await api(app, "POST", "/api/v1/outline", { type: "scene", title: "码头对峙", parent_id: chId });
    expect(sc2.status).toBe(201);
    expect(sc2.body.data.id).toMatch(/^sc-/);
    const sc2Id = sc2.body.data.id;

    const tree = await api(app, "GET", "/api/v1/outline");
    expect(tree.status).toBe(200);
    expect(tree.body.data.id).toBe("root");
    const volNode = tree.body.data.children[0];
    expect(volNode.id).toBe(volId);
    expect(volNode.type).toBe("volume");
    expect(volNode.title).toBe("第一卷");
    const chNode = volNode.children[0];
    expect(chNode.id).toBe(chId);
    expect(chNode.type).toBe("chapter");
    expect(chNode.children.map((n: { id: string }) => n.id)).toEqual([sc1Id, sc2Id]);

    const char = await api(app, "POST", "/api/v1/entity/character", {
      name: "林晚",
      data: { role: "主角", status: "active" },
    });
    expect(char.status).toBe(201);
    expect(char.body.data.id).toMatch(/^char-/);
    const charId = char.body.data.id;

    const set = await api(app, "POST", "/api/v1/entity/setting", { name: "雾城", data: { category: "都市" } });
    expect(set.status).toBe(201);
    expect(set.body.data.id).toMatch(/^set-/);
    const setId = set.body.data.id;

    const loc = await api(app, "POST", "/api/v1/entity/location", { name: "临江码头", data: { type: "地标" } });
    expect(loc.status).toBe(201);
    expect(loc.body.data.id).toMatch(/^loc-/);
    const locId = loc.body.data.id;
    const locDetail = await api(app, "GET", `/api/v1/entity/location/${locId}`);
    expect(locDetail.status).toBe(200);
    expect(locDetail.body.data.name).toBe("临江码头");
    expect(locDetail.body.data.data).toEqual({ type: "地标" });

    const hook = await api(app, "POST", "/api/v1/entity/hook", {
      name: "身世之谜",
      data: { status: "planted", payoff_timing: "endgame" },
    });
    expect(hook.status).toBe(201);
    expect(hook.body.data.id).toMatch(/^hook-/);
    const hookId = hook.body.data.id;

    const rel = await api(app, "POST", "/api/v1/relation", {
      source_type: "character",
      source_id: charId,
      target_type: "setting",
      target_id: setId,
      relation_type: "belongs_to",
    });
    expect(rel.status).toBe(201);
    expect(rel.body.data.id).toMatch(/^rel-/);
    expect(rel.body.data.relation).toEqual({
      sourceType: "character",
      sourceId: charId,
      targetType: "setting",
      targetId: setId,
      relationType: "belongs_to",
    });

    const dup = await api(app, "POST", "/api/v1/relation", {
      source_type: "character",
      source_id: charId,
      target_type: "setting",
      target_id: setId,
      relation_type: "belongs_to",
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("RELATION_EXISTS");

    const edge = await api(app, "POST", "/api/v1/relation", {
      source_type: "outline_node",
      source_id: sc1Id,
      target_type: "outline_node",
      target_id: sc2Id,
      relation_type: "plot_edge",
      metadata: { label: "路径A" },
    });
    expect(edge.status).toBe(201);
    expect(edge.body.data.id).toMatch(/^rel-/);
    const edgeId = edge.body.data.id;

    const edges = await api(app, "GET", "/api/v1/relation?depth=1&relation_type=plot_edge");
    expect(edges.status).toBe(200);
    const edgeRow = edges.body.data.relations.find((r: { id: string }) => r.id === edgeId);
    expect(edgeRow).toBeDefined();
    expect(edgeRow.sourceId).toBe(sc1Id);
    expect(edgeRow.targetId).toBe(sc2Id);
    expect(edgeRow.metadata).toEqual({ label: "路径A" });

    const delta = await api(app, "POST", "/api/v1/delta", {
      node_id: chId,
      target_type: "character",
      target_id: charId,
      changes: [{ field: "status", op: "update", from: "active", to: "wounded" }],
      description: "夜访雾城时受伤",
    });
    expect(delta.status).toBe(201);
    expect(delta.body.data.id).toMatch(/^delta-/);
    expect(delta.body.data.applied.changes[0]).toEqual({ field: "status", op: "update", from: "active", to: "wounded" });

    const sceneAnchor = await api(app, "POST", "/api/v1/delta", {
      node_id: sc1Id,
      target_type: "character",
      target_id: charId,
      changes: [{ field: "status", op: "set", to: "active" }],
      description: "场景锚点应被拒",
    });
    expect(sceneAnchor.status).toBe(400);
    expect(sceneAnchor.body.error.code).toBe("VALIDATION_ERROR");

    const compute = await api(app, "POST", "/api/v1/delta/compute", {
      target_type: "character",
      target_id: charId,
      at_node_id: sc1Id,
    });
    expect(compute.status).toBe(200);
    expect(compute.body.data.state.status).toBe("wounded");
    expect(compute.body.data.state.role).toBe("主角");
    expect(compute.body.data.appliedDeltas).toHaveLength(1);
    expect(compute.body.data.conflicts).toEqual([]);

    const computeSc2 = await api(app, "POST", "/api/v1/delta/compute", {
      target_type: "character",
      target_id: charId,
      at_node_id: sc2Id,
    });
    expect(computeSc2.status).toBe(200);
    expect(computeSc2.body.data.state.status).toBe("wounded");

    const del = await api(app, "DELETE", `/api/v1/entity/character/${charId}`);
    expect(del.status).toBe(200);
    expect(del.body.data.deleted).toBe(true);
    expect(del.body.data.cascaded.relations).toBeGreaterThanOrEqual(1);
    expect(del.body.data.cascaded.deltas).toBeGreaterThanOrEqual(1);

    const afterDelete = await api(app, "GET", `/api/v1/entity/character/${charId}`);
    expect(afterDelete.status).toBe(404);
    expect(afterDelete.body.error.code).toBe("ENTITY_NOT_FOUND");

    const trash = await api(app, "GET", "/api/v1/trash");
    expect(trash.status).toBe(200);
    const inTrash = trash.body.data.entities.find((e: { id: string }) => e.id === charId);
    expect(inTrash).toBeDefined();
    expect(inTrash.type).toBe("character");
    expect(inTrash.name).toBe("林晚");
    expect(inTrash.deletedAt).toBeTypeOf("string");

    const restore = await api(app, "POST", `/api/v1/trash/entity/character/${charId}/restore`);
    expect(restore.status).toBe(200);
    expect(restore.body.data.restored).toBe(true);
    expect(restore.body.data.restoredRelations).toBeGreaterThanOrEqual(1);
    expect(restore.body.data.restoredDeltas).toBeGreaterThanOrEqual(1);

    const trash2 = await api(app, "GET", "/api/v1/trash");
    expect(trash2.status).toBe(200);
    expect(trash2.body.data.entities.find((e: { id: string }) => e.id === charId)).toBeUndefined();

    const detail = await api(app, "GET", `/api/v1/entity/character/${charId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.name).toBe("林晚");
    expect(detail.body.data.relations).toHaveLength(1);
    expect(detail.body.data.relations[0].relationType).toBe("belongs_to");
    expect(detail.body.data.deltaCount).toBeGreaterThanOrEqual(1);

    const compute2 = await api(app, "POST", "/api/v1/delta/compute", {
      target_type: "character",
      target_id: charId,
      at_node_id: sc1Id,
    });
    expect(compute2.status).toBe(200);
    expect(compute2.body.data.state.status).toBe("wounded");

    const plant = await api(app, "POST", "/api/v1/relation", {
      source_type: "outline_node",
      source_id: chId,
      target_type: "hook",
      target_id: hookId,
      relation_type: "plants",
    });
    expect(plant.status).toBe(201);

    const sceneHookAnchor = await api(app, "POST", "/api/v1/relation", {
      source_type: "outline_node",
      source_id: sc2Id,
      target_type: "hook",
      target_id: hookId,
      relation_type: "advances",
    });
    expect(sceneHookAnchor.status).toBe(400);
    expect(sceneHookAnchor.body.error.code).toBe("VALIDATION_ERROR");

    const advance = await api(app, "POST", "/api/v1/relation", {
      source_type: "outline_node",
      source_id: chId,
      target_type: "hook",
      target_id: hookId,
      relation_type: "advances",
    });
    expect(advance.status).toBe(201);

    const plants = await api(app, "GET", "/api/v1/relation?depth=1&source_type=outline_node&relation_type=plants");
    expect(plants.status).toBe(200);
    expect(plants.body.data.relations).toHaveLength(1);
    expect(plants.body.data.relations[0].sourceId).toBe(chId);
    expect(plants.body.data.relations[0].targetId).toBe(hookId);
    expect(plants.body.data.relations[0].targetName).toBe("身世之谜");

    const advances = await api(app, "GET", "/api/v1/relation?depth=1&source_type=outline_node&relation_type=advances");
    expect(advances.status).toBe(200);
    expect(advances.body.data.relations.map((r: { sourceId: string }) => r.sourceId)).toEqual([chId]);

    const chatRes = await app.request("/api/v1/chat", {
      method: "POST",
      headers: { ...HOST_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({ message: "帮我看看大纲" }),
    });
    expect(chatRes.status).toBe(200);
    expect(chatRes.headers.get("content-type")).toContain("text/event-stream");

    const frames = await readSseFrames(chatRes);
    const frameNames = frames.map((f) => f.event);
    expect(frameNames[0]).toBe("session");
    expect(frameNames[frameNames.length - 1]).toBe("agent_end");
    expect(frameNames).toContain("message_update");
    expect(frameNames).toContain("tool_execution_start");
    expect(frameNames).toContain("tool_execution_end");
    const sessionId = (frames[0].data as { session_id: string }).session_id;
    expect(sessionId.length).toBeGreaterThan(0);

    const toolEnd = frames.find((f) => f.event === "tool_execution_end")!.data as {
      toolName: string;
      isError: boolean;
      result: { content: Array<{ type: string; text: string }> };
    };
    expect(toolEnd.toolName).toBe("get_outline");
    expect(toolEnd.isError).toBe(false);
    const outlineJson = JSON.parse(toolEnd.result.content[0]!.text) as { id: string; children: Array<{ title: string }> };
    expect(outlineJson.id).toBe("root");
    expect(outlineJson.children[0]!.title).toBe("第一卷");

    const sessions = await api(app, "GET", "/api/v1/chat/sessions");
    expect(sessions.status).toBe(200);
    expect(sessions.body.data.sessions).toHaveLength(1);
    expect(sessions.body.data.sessions[0].id).toBe(sessionId);
    expect(sessions.body.data.sessions[0].messageCount).toBe(4);

    const msgs = await api(app, "GET", `/api/v1/chat/sessions/${sessionId}/messages`);
    expect(msgs.status).toBe(200);
    expect(msgs.body.data.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(msgs.body.data.messages[0].content).toBe("帮我看看大纲");
    expect(msgs.body.data.messages[1].toolCalls).toHaveLength(1);
    expect(msgs.body.data.messages[1].toolCalls[0].name).toBe("get_outline");
    expect(msgs.body.data.messages[2].toolCallId).toBe(msgs.body.data.messages[1].toolCalls[0].id);
    expect(msgs.body.data.messages[3].content).toBe("大纲共一卷、一章、两场，结构完整。");

    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("propose_create_entity", { type: "character", name: "AI 提案角色" })]),
      fauxAssistantMessage("已提交角色创建提案，请确认。"),
    ]);
    const proposeRes = await app.request("/api/v1/chat", {
      method: "POST",
      headers: { ...HOST_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({ message: "新建一个角色" }),
    });
    expect(proposeRes.status).toBe(200);

    const proposeFrames = await readSseFrames(proposeRes);
    const proposeToolEnd = proposeFrames.find((f) => f.event === "tool_execution_end")!.data as {
      toolName: string;
      result: { details?: { proposal_id: string; type: string; preview: Record<string, unknown> } };
    };
    expect(proposeToolEnd.toolName).toBe("propose_create_entity");
    const proposal = proposeToolEnd.result.details!;
    expect(proposal.proposal_id).toMatch(/^prop_/);
    expect(proposal.type).toBe("propose_create_entity");
    expect(typeof proposal.preview.summary).toBe("string");

    const confirmed = await api(app, "POST", `/api/v1/proposal/${proposal.proposal_id}/confirm`);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.confirmed).toBe(true);
    expect(confirmed.body.data.result.id).toMatch(/^char-/);

    const chars = await api(app, "GET", "/api/v1/entity/character");
    expect(chars.status).toBe(200);
    expect(chars.body.data.items.map((e: { name: string }) => e.name)).toContain("AI 提案角色");

    const dupConfirm = await api(app, "POST", `/api/v1/proposal/${proposal.proposal_id}/confirm`);
    expect(dupConfirm.status).toBe(404);
    expect(dupConfirm.body.error.code).toBe("PROPOSAL_NOT_FOUND");

    const sessions2 = await api(app, "GET", "/api/v1/chat/sessions");
    expect(sessions2.status).toBe(200);
    expect(sessions2.body.data.sessions).toHaveLength(2);
  });
});
