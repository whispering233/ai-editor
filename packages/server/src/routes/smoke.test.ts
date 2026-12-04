// S11.2 端到端冒烟测试：脚本化走查核心链路
// 建项目 → 建大纲 → 建实体 → 建关系 → Delta → 回收站 → 伏笔 → 对话 → 提案确认
//
// 形态（任务卡既定决策）：
// - 走 HTTP 层：Hono app.request + 真实中间件（errorHandler/originCheck）
// + 真实 tmp 项目目录（project.json/outline.json/data.db 三文件落盘），非独立 node 脚本——
// 沿用仓库测试基建，`pnpm --filter @whispering233/ai-editor-server test` 全绿即「脚本全绿」。
// - 对话链路用 mock produce 注入（createChatRoutes({ produce })，不经真实 DeepSeek）：
// mock 模仿真实 LLM——第 1 轮输出文本 + get_outline 工具调用（**不注入 dispatcher**，
// 走真实 createToolDispatcher 在真实项目上执行真实工具），第 2 轮纯文本收尾；
// 步骤 9 独立 mock 走 propose_create_entity → tool 帧 details 提案载荷 → confirm → 真实落库。
// - 自包含：不修改任何现有文件；SSE 解析/装配 helper 参照 chat.test.ts 同款写法复制。
//
// 断言风格：单条长 it 按 9 步顺序执行（步骤间强依赖 id 流转，连贯性优先，可读性靠
// 编号注释保证）；响应包裹{success:true,data}/{success:false,error:{code,message}}；
// 请求体 snake_case、响应 camelCase；软删/还原级联计数只断言 >= 1（非本卡目标，不死抠数字）。
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
  InMemoryCredentialStore,
} from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { createProjectRuntime, defaultProposalStore, openProjectSessionManager } from "@whispering233/ai-editor-agent";
import type { RuntimeFactory } from "../chat-runtime.js";
import { errorHandler, ok } from "../middleware/error.js";
import {
  closeProject,
  getCurrentProject,
  setCurrentProject,
} from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { initDebugConfig } from "../debug.js";
import { projectRoutes } from "./project.js";
import { setProjectRoot } from "../workspace.js";
import { createChatRoutes } from "./chat.js";
import { deltaRoutes } from "./delta.js";
import { entityRoutes } from "./entity.js";
import { outlineRoutes } from "./outline.js";
import { proposalRoutes } from "./proposal.js";
import { relationRoutes } from "./relation.js";
import { settingsRoutes } from "./settings.js";
import { trashRoutes } from "./trash.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "smoke-"));
  tmpDirs.push(dir);
  return dir;
}

/**
 * 组装全链路测试 app（镜像 index.ts 装配：错误兜底 → 来源校验 → 全部业务路由）。
 * 项目上下文不经按请求中间件——业务读 `getCurrentProject()` / `requireCurrentProject()` 单例。
 * chat 路由经 createChatRoutes(deps) 注入（S11.2：mock produce 不经真实 DeepSeek）。
 */
function buildApp(chat: Hono): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.get("/api/v1/health", (c) => c.json(ok({ status: "ok" })));
  app.route("/api/v1/settings", settingsRoutes);
  app.route("/api/v1/entity", entityRoutes);
  app.route("/api/v1/project", projectRoutes);
  app.route("/api/v1/outline", outlineRoutes);
  app.route("/api/v1/trash", trashRoutes);
  app.route("/api/v1/relation", relationRoutes);
  app.route("/api/v1/delta", deltaRoutes);
  app.route("/api/v1/chat", chat);
  app.route("/api/v1/proposal", proposalRoutes);
  return app;
}

// ============ 对话链路（离线 faux provider，不碰真实 DeepSeek） ============

/**
 * 冒烟用对话运行时工厂：faux provider（离线的脚本化模型）+ 真实项目 sessions/ 落盘。
 * 与生产 defaultRuntimeFactory 同构，只把模型换成脚本——链路其余部分（工具、会话、SSE）全真。
 */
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

// ============ HTTP 请求辅助 ============

/**
 * JSON 接口调用辅助（GET/POST/PUT/DELETE 通用）：
 * 返回状态码 + 完整响应体（body 类型沿用 Hono Response.json 的松散推断——与现有路由测试
 * 的 `(await res.json).data` 断言风格一致，避免逐字段类型收窄样板）。
 */
async function api(app: Hono, method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body === undefined ? HOST_HEADERS : { ...HOST_HEADERS, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

// ============ SSE 解析辅助（S7.6 同款，复制自 chat.test.ts） ============

interface SseFrame {
  event: string;
  data: unknown;
}

/** 解析单个 SSE 帧（event/data 提取；data JSON 解析失败保留原文） */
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
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
 // 保留原文（非 JSON data 属异常流，测试中不应出现）
  }
  return { event, data };
}

/** 读取 SSE 响应直至流结束/超时（返回全部帧）；超时兜底 cancel 并吸收挂起 read 的拒绝 */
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
  await pending?.catch(() => {}); // 吸收 cancel 引起的挂起 read 拒绝（unhandled rejection 防御）
  return frames;
}

// ============ 环境隔离（参照 chat.test.ts：项目单例 / 提案仓 / HOME / key / 调试配置） ============

let originalHome: string | undefined;
let originalUserProfile: string | undefined;
let originalKey: string | undefined;

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-smoke-"));
  setCurrentProject(null);
  setProjectRoot(tmpRoot); // 创作根（书架模式语义；冒烟链路不用 list，仅为装配完整性）
  defaultProposalStore.clear(); // 提案仓为模块级单例，测试间隔离（get_outline 不产提案，防御性清空）
  originalHome = process.env.HOME;
  originalUserProfile = process.env.USERPROFILE;
  originalKey = process.env.DEEPSEEK_API_KEY;
  process.env.HOME = tmpRoot; // 用户级配置隔离（key 来源；mock produce 注入时不读 key，防御性）
  process.env.USERPROFILE = tmpRoot; // Windows：os.homedir() 只读 USERPROFILE（HOME 改了没用）
  expect(homedir()).toBe(tmpRoot); // 沙箱守卫：失效就这里红，而不是静默读写真实家目录
  delete process.env.DEEPSEEK_API_KEY;
  initDebugConfig(undefined); // 调试默认全关（无配置文件）
});

afterEach(() => {
  const cur = getCurrentProject();
  if (cur !== null) {
    closeProject(cur);
    setCurrentProject(null);
  }
  setProjectRoot(null);
  defaultProposalStore.clear();
  initDebugConfig(undefined);
  if (originalHome !== undefined) process.env.HOME = originalHome;
  else delete process.env.HOME;
  if (originalUserProfile !== undefined) process.env.USERPROFILE = originalUserProfile;
  else delete process.env.USERPROFILE;
  if (originalKey !== undefined) process.env.DEEPSEEK_API_KEY = originalKey;
  else delete process.env.DEEPSEEK_API_KEY;
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ============ S11.2 端到端冒烟链路（8 步） ============

describe("S11.2 端到端冒烟：建项目→大纲→实体→关系→Delta→回收站→伏笔→对话（真实 HTTP + tmp 项目 + 离线 faux LLM）", () => {
  it("完整链路 8 步走查全绿", async () => {
    const projectDir = makeTmpDir();

 // 离线 LLM（决策：对话链路注入 faux 运行时工厂，不经真实 DeepSeek）：
 // 第 1 轮：文本 + get_outline 工具调用（真实工具在真实项目上执行）；第 2 轮：纯文本收尾。
    const { factory, faux } = await createFauxChat();
    faux.setResponses([
      fauxAssistantMessage([fauxText("让我看看大纲。"), fauxToolCall("get_outline", {})]),
      fauxAssistantMessage("大纲共一卷、一章、两场，结构完整。"),
    ]);
    const app = buildApp(createChatRoutes({ runtimeFactory: factory }));

 // ============ 步骤 1：建项目（create + open + config，三文件落地） ============
    const created = await api(app, "POST", "/api/v1/project/create", {
      path: projectDir,
      config: { name: "冒烟测试书" },
    });
    expect(created.status).toBe(200);
    expect(created.body.data.created).toBe(true);
    expect(created.body.data.id).toMatch(/^proj-/);
    expect(created.body.data.path).toBe(projectDir);
    const projectId = created.body.data.id;

 // 三文件落地（project.json + outline.json + data.db）
    expect(existsSync(join(projectDir, "project.json"))).toBe(true);
    expect(existsSync(join(projectDir, "outline.json"))).toBe(true);
    expect(existsSync(join(projectDir, "data.db"))).toBe(true);

 // create 不自动打开（S1.2 语义：config 仍 409 NO_PROJECT_OPEN）→ open 后 config 可读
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

 // ============ 步骤 2：建大纲（严格三层，parent_id 必填） ============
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

 // 整树结构验证：卷→章→场景严格三层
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

 // ============ 步骤 3：建实体（四类各一，id 前缀校验） ============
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
 // 详情可访问（详情页字段：data 完整透传）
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

 // ============ 步骤 4：建关系（实体关系 + plot_edge；重复三元组 409） ============
 // ① 实体关系（character → setting，belongs_to）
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

 // 重复建同三元组 → 409 RELATION_EXISTS
    const dup = await api(app, "POST", "/api/v1/relation", {
      source_type: "character",
      source_id: charId,
      target_type: "setting",
      target_id: setId,
      relation_type: "belongs_to",
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("RELATION_EXISTS");

 // ② plot_edge（scene1 → scene2，metadata.label，画布连线）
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

 // GET /relation 按 relation_type 过滤（depth=1 紧邻）
    const edges = await api(app, "GET", "/api/v1/relation?depth=1&relation_type=plot_edge");
    expect(edges.status).toBe(200);
    const edgeRow = edges.body.data.relations.find((r: { id: string }) => r.id === edgeId);
    expect(edgeRow).toBeDefined();
    expect(edgeRow.sourceId).toBe(sc1Id);
    expect(edgeRow.targetId).toBe(sc2Id);
    expect(edgeRow.metadata).toEqual({ label: "路径A" });

 // ============ 步骤 5：Delta（卡 1.2：锚点仅章；卡 1.4：章序前缀累积） ============
 // 触发节点 = 章（卷/场景锚点被拒绝，见下方拒绝分支）；变更挂章后，该章及其后章节的计算均包含它在内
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

 // 非章锚点（场景）→ 400 VALIDATION_ERROR（卡 1.2 收紧）
    const sceneAnchor = await api(app, "POST", "/api/v1/delta", {
      node_id: sc1Id,
      target_type: "character",
      target_id: charId,
      changes: [{ field: "status", op: "set", to: "active" }],
      description: "场景锚点应被拒",
    });
    expect(sceneAnchor.status).toBe(400);
    expect(sceneAnchor.body.error.code).toBe("VALIDATION_ERROR");

 // 到达 scene1：章序前缀（章序 ≤ scene1 所属章）累积章 Delta → status = wounded
    const compute = await api(app, "POST", "/api/v1/delta/compute", {
      target_type: "character",
      target_id: charId,
      at_node_id: sc1Id,
    });
    expect(compute.status).toBe(200);
    expect(compute.body.data.state.status).toBe("wounded");
    expect(compute.body.data.state.role).toBe("主角"); // 初始 data 保留
    expect(compute.body.data.appliedDeltas).toHaveLength(1);
    expect(compute.body.data.conflicts).toEqual([]);

 // 到达 scene2（同一章下的兄弟场景）：章在两者路径上都 → 同样累积（兄弟**章**不参与见 delta.test.ts）
    const computeSc2 = await api(app, "POST", "/api/v1/delta/compute", {
      target_type: "character",
      target_id: charId,
      at_node_id: sc2Id,
    });
    expect(computeSc2.status).toBe(200);
    expect(computeSc2.body.data.state.status).toBe("wounded");

 // ============ 步骤 6：回收站（软删 → 列表 → 级联还原 → 常规查询恢复） ============
    const del = await api(app, "DELETE", `/api/v1/entity/character/${charId}`);
    expect(del.status).toBe(200);
    expect(del.body.data.deleted).toBe(true);
    expect(del.body.data.cascaded.relations).toBeGreaterThanOrEqual(1); // belongs_to 级联软删
    expect(del.body.data.cascaded.deltas).toBeGreaterThanOrEqual(1); // 步骤 5 的 Delta 级联软删

 // 软删后常规查询 404（常规查询默认过滤软删对象）
    const afterDelete = await api(app, "GET", `/api/v1/entity/character/${charId}`);
    expect(afterDelete.status).toBe(404);
    expect(afterDelete.body.error.code).toBe("ENTITY_NOT_FOUND");

 // 回收站列表包含该实体
    const trash = await api(app, "GET", "/api/v1/trash");
    expect(trash.status).toBe(200);
    const inTrash = trash.body.data.entities.find((e: { id: string }) => e.id === charId);
    expect(inTrash).toBeDefined();
    expect(inTrash.type).toBe("character");
    expect(inTrash.name).toBe("林晚");
    expect(inTrash.deletedAt).toBeTypeOf("string");

 // 还原（级联还原关联关系与 Delta）
    const restore = await api(app, "POST", `/api/v1/trash/entity/character/${charId}/restore`);
    expect(restore.status).toBe(200);
    expect(restore.body.data.restored).toBe(true);
    expect(restore.body.data.restoredRelations).toBeGreaterThanOrEqual(1);
    expect(restore.body.data.restoredDeltas).toBeGreaterThanOrEqual(1);

 // 还原生效：回收站不再包含 + 常规查询可访问（还原后端点可见）
    const trash2 = await api(app, "GET", "/api/v1/trash");
    expect(trash2.status).toBe(200);
    expect(trash2.body.data.entities.find((e: { id: string }) => e.id === charId)).toBeUndefined();

    const detail = await api(app, "GET", `/api/v1/entity/character/${charId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.name).toBe("林晚");
    expect(detail.body.data.relations).toHaveLength(1); // belongs_to 级联还原后可见
    expect(detail.body.data.relations[0].relationType).toBe("belongs_to");
    expect(detail.body.data.deltaCount).toBeGreaterThanOrEqual(1); // Delta 级联还原

 // Delta 级联还原后 compute 语义恢复
    const compute2 = await api(app, "POST", "/api/v1/delta/compute", {
      target_type: "character",
      target_id: charId,
      at_node_id: sc1Id,
    });
    expect(compute2.status).toBe(200);
    expect(compute2.body.data.state.status).toBe("wounded");

 // ============ 步骤 7：伏笔（plants/advances 关系，**章**节点 → hook，方向；锚点仅章） ============
    const plant = await api(app, "POST", "/api/v1/relation", {
      source_type: "outline_node",
      source_id: chId,
      target_type: "hook",
      target_id: hookId,
      relation_type: "plants",
    });
    expect(plant.status).toBe(201);

 // 场景锚点 → 400 VALIDATION_ERROR（卡片 1.3：伏笔锚点仅章）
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

 // S9.2 语义：伏笔标记数据源（source_type=outline_node & relation_type=plants）
    const plants = await api(app, "GET", "/api/v1/relation?depth=1&source_type=outline_node&relation_type=plants");
    expect(plants.status).toBe(200);
    expect(plants.body.data.relations).toHaveLength(1);
    expect(plants.body.data.relations[0].sourceId).toBe(chId);
    expect(plants.body.data.relations[0].targetId).toBe(hookId);
    expect(plants.body.data.relations[0].targetName).toBe("身世之谜");

    const advances = await api(app, "GET", "/api/v1/relation?depth=1&source_type=outline_node&relation_type=advances");
    expect(advances.status).toBe(200);
    expect(advances.body.data.relations.map((r: { sourceId: string }) => r.sourceId)).toEqual([chId]);

 // ============ 步骤 8：对话（离线 faux LLM 两轮：工具调用轮 + 文本收尾轮；pi 事件投影） ============
    const chatRes = await app.request("/api/v1/chat", {
      method: "POST",
      headers: { ...HOST_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({ message: "帮我看看大纲" }),
    });
    expect(chatRes.status).toBe(200);
    expect(chatRes.headers.get("content-type")).toContain("text/event-stream");

    const frames = await readSseFrames(chatRes);
    const frameNames = frames.map((f) => f.event);
 // 事件集（docs/api/80-api-chat.md）：首帧 session + 消息生命周期 + 工具执行 + 末帧 agent_end；无 partial
    expect(frameNames[0]).toBe("session");
    expect(frameNames[frameNames.length - 1]).toBe("agent_end");
    expect(frameNames).toContain("message_update");
    expect(frameNames).toContain("tool_execution_start");
    expect(frameNames).toContain("tool_execution_end");
    const sessionId = (frames[0].data as { session_id: string }).session_id;
    expect(sessionId.length).toBeGreaterThan(0);

 // 工具结果为真实工具执行结果（真实项目上的 get_outline）：大纲树 JSON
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

 // 会话落盘：列表 + 消息投影（user/assistant/tool/assistant，工具调用 id 成对）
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

 // ============ 步骤 9：提案链路（AI 写操作端到端：propose 工具 → tool_execution_end.details → confirm → 真实落库） ============
 // 同一 open 项目、同一 faux 工厂：第 1 轮 = propose_create_entity 工具调用（真实工具入仓），
 // 第 2 轮纯文本收尾；defaultProposalStore 是模块级单例，提案与 confirm 路由同仓（生产单进程语义）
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
 // 提案载荷随 tool_execution_end 帧到达（不再有独立 proposal 事件，见 docs/api/80-api-chat.md）
    const proposeToolEnd = proposeFrames.find((f) => f.event === "tool_execution_end")!.data as {
      toolName: string;
      result: { details?: { proposal_id: string; type: string; preview: Record<string, unknown> } };
    };
    expect(proposeToolEnd.toolName).toBe("propose_create_entity");
    const proposal = proposeToolEnd.result.details!;
    expect(proposal.proposal_id).toMatch(/^prop_/);
    expect(proposal.type).toBe("propose_create_entity");
    expect(typeof proposal.preview.summary).toBe("string");

 // confirm → executor 真实落库（快照重校验 + 一次性消费；result = 新建实体 { id }）
    const confirmed = await api(app, "POST", `/api/v1/proposal/${proposal.proposal_id}/confirm`);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.confirmed).toBe(true);
    expect(confirmed.body.data.result.id).toMatch(/^char-/);

 // 实体真实落库可见（GET /entity/character 列表含新角色）
    const chars = await api(app, "GET", "/api/v1/entity/character");
    expect(chars.status).toBe(200);
    expect(chars.body.data.items.map((e: { name: string }) => e.name)).toContain("AI 提案角色");

 // 一次性消费：重复 confirm → 404 PROPOSAL_NOT_FOUND（终态守卫）
    const dupConfirm = await api(app, "POST", `/api/v1/proposal/${proposal.proposal_id}/confirm`);
    expect(dupConfirm.status).toBe(404);
    expect(dupConfirm.body.error.code).toBe("PROPOSAL_NOT_FOUND");

 // 会话落库（步骤 8 + 步骤 9 共 2 个会话，按项目隔离）
    const sessions2 = await api(app, "GET", "/api/v1/chat/sessions");
    expect(sessions2.status).toBe(200);
    expect(sessions2.body.data.sessions).toHaveLength(2);
  });
});
