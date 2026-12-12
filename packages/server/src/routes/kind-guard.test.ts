import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { OutlineFileTree, WorkspaceKind } from "@whispering233/ai-editor-shared";
import { SCHEMA_VERSION, readProjectFile } from "@whispering233/ai-editor-db";
import { buildProposal } from "@whispering233/ai-editor-tools";
import type { ServerHandle } from "../index.js";
import { errorHandler, okShared } from "../middleware/error.js";
import { requireKind } from "../middleware/kind.js";
import { KIND_GUARDED_MOUNTS } from "../mounts.js";
import { getCurrentProject, setCurrentProject } from "../project-context.js";
import { defaultProposalStore } from "@whispering233/ai-editor-agent";
import {
  bootTestServer,
  createTestBook,
  HOST_HEADERS,
  JSON_HEADERS,
  readEnvelope,
  T0,
  projectCycle,
  sandboxHome,
} from "../test-support/index.js";
import type { TestEnvelope } from "../test-support/index.js";

const NOVEL_ONLY_MESSAGE = "该端点仅适用于小说工作区";

sandboxHome();
projectCycle();

function novelOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "风起",
        updated_at: T0,
        children: [{ id: "ch-1", type: "chapter", title: "初见", updated_at: T0, children: [] }],
      },
    ],
  };
}

function emptyOutline(): OutlineFileTree {
  return { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] };
}

async function startWorkspace(kind: WorkspaceKind, outline: OutlineFileTree = emptyOutline()): Promise<ServerHandle> {
  const handle = await bootTestServer(createTestBook({ kind, outline }));
  expect(handle.project?.config.kind, "前置：服务已打开该工作区").toBe(kind);
  return handle;
}

async function probe(
  handle: ServerHandle,
  req: { method: string; path: string; body?: unknown },
): Promise<TestEnvelope> {
  const res = await handle.app.request(req.path, {
    method: req.method,
    headers: req.body === undefined ? HOST_HEADERS : JSON_HEADERS,
    ...(req.body === undefined ? {} : { body: JSON.stringify(req.body) }),
  });
  return readEnvelope(res);
}

const NOVEL_GROUP_PROBES: { group: string; method: string; path: string; body?: unknown; novelStatus: number }[] = [
  { group: "entity", method: "GET", path: "/api/v1/entity/character", novelStatus: 200 },
  { group: "outline", method: "GET", path: "/api/v1/outline", novelStatus: 200 },
  { group: "manuscript", method: "GET", path: "/api/v1/manuscript/ch-1", novelStatus: 200 },
  { group: "annotation", method: "GET", path: "/api/v1/annotation?chapter_id=ch-1", novelStatus: 200 },
  { group: "writing-stats", method: "GET", path: "/api/v1/writing-stats", novelStatus: 200 },
  { group: "analysis", method: "POST", path: "/api/v1/analysis/text", novelStatus: 200 },
  { group: "diagnostics", method: "GET", path: "/api/v1/diagnostics/health", novelStatus: 200 },
  { group: "search", method: "GET", path: "/api/v1/search?q=x", novelStatus: 200 },
  { group: "relation", method: "GET", path: "/api/v1/relation?depth=1", novelStatus: 200 },
  { group: "delta", method: "GET", path: "/api/v1/delta/node/ch-1", novelStatus: 200 },
  { group: "trash", method: "GET", path: "/api/v1/trash", novelStatus: 200 },
  { group: "names", method: "POST", path: "/api/v1/names/resolve", body: { ids: [] }, novelStatus: 200 },
  { group: "hook", method: "GET", path: "/api/v1/hook/written-unresolved", novelStatus: 200 },
  { group: "proposal", method: "POST", path: "/api/v1/proposal/p-x/confirm", novelStatus: 404 },
  { group: "deduction", method: "GET", path: "/api/v1/deduction/sessions", novelStatus: 200 },
];

describe("工作区类型守卫（requireKind）", () => {
  it("探针表覆盖挂载表里的每个 novel 组（漏一组即红）", () => {
    const guarded = KIND_GUARDED_MOUNTS.filter((mount) => mount.kind === "novel").map((mount) =>
      mount.path.replace(/^\//, ""),
    );
    const probed = NOVEL_GROUP_PROBES.map((item) => item.group);
    expect(new Set(probed)).toEqual(new Set(guarded));
    expect(probed.length).toBe(guarded.length);
  });

  it("练习工作区访问小说语义路由组 → 每组一条端点均 400 KIND_MISMATCH（固定文案）", async () => {
    const practice = await startWorkspace("practice");
    for (const item of NOVEL_GROUP_PROBES) {
      const res = await probe(practice, item);
      expect(res.status, `${item.group} ${item.method} ${item.path}`).toBe(400);
      expect(res.code, `${item.group} ${item.method} ${item.path}`).toBe("KIND_MISMATCH");
      expect(res.message, `${item.group} ${item.method} ${item.path}`).toBe(NOVEL_ONLY_MESSAGE);
    }
  });

  it("小说工作区上同一批端点照常（守卫不改写既有行为）", async () => {
    const novel = await startWorkspace("novel", novelOutline());
    for (const item of NOVEL_GROUP_PROBES) {
      const res = await probe(novel, item);
      expect(res.status, `${item.group} ${item.method} ${item.path}`).toBe(item.novelStatus);
      expect(res.code, `${item.group} ${item.method} ${item.path}`).not.toBe("KIND_MISMATCH");
    }
  });

  it("通用组（project / backup / chat / settings）在练习工作区上均放行；config 读侧字段原样", async () => {
    const practice = await startWorkspace("practice");
    const probes = [
      { path: "/api/v1/project/config", status: 200 },
      { path: "/api/v1/project/list", status: 200 },
      { path: "/api/v1/project/backups", status: 200 },
      { path: "/api/v1/chat/sessions", status: 200 },
      { path: "/api/v1/settings/llm", status: 200 },
    ];
    for (const item of probes) {
      const res = await probe(practice, { method: "GET", path: item.path });
      expect(res.status, item.path).toBe(item.status);
      expect(res.code, item.path).toBeUndefined();
    }
    const config = await practice.app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    const body = (await config.json()) as { data: { kind: string; currentPosition: unknown; deductionNodes: unknown } };
    expect(body.data.kind).toBe("practice");
    expect(body.data.currentPosition).toBeNull();
    expect(body.data.deductionNodes).toEqual([]);
  });

  it("无当前工作区 → 守卫放行，既有 409 NO_PROJECT_OPEN 语义不变", async () => {
    const novel = await startWorkspace("novel", novelOutline());
    setCurrentProject(null);
    const res = await probe(novel, { method: "GET", path: "/api/v1/entity/character" });
    expect(res.status).toBe(409);
    expect(res.code).toBe("NO_PROJECT_OPEN");
  });

  it("反向：requireKind(\"practice\") 在小说工作区上 → 400 KIND_MISMATCH（文案随被要求的 kind）", async () => {
    const app = new Hono();
    app.onError(errorHandler());
    app.use("/api/v1/practice/*", requireKind("practice"));
    app.get("/api/v1/practice/targets", (c) => c.json(okShared<{ targets: unknown[] }>({ targets: [] })));

    const novel = await startWorkspace("novel", novelOutline());
    const denied = await app.request("/api/v1/practice/targets", { headers: HOST_HEADERS });
    expect(denied.status, "小说工作区访问练习端点").toBe(400);
    expect(((await denied.json()) as { error: { code: string; message: string } }).error).toEqual({
      code: "KIND_MISMATCH",
      message: "该端点仅适用于练习工作区",
    });
    expect(novel.project?.config.kind).toBe("novel");

    await startWorkspace("practice");
    const allowed = await app.request("/api/v1/practice/targets", { headers: HOST_HEADERS });
    expect(allowed.status, "练习工作区访问练习端点").toBe(200);
  });
});

describe("proposal 路由组的工作区类型约束", () => {
  it("练习工作区：真造提案 + confirm → 400 KIND_MISMATCH（不是 404，提案未被消费）", async () => {
    const practice = await startWorkspace("practice");
    const project = getCurrentProject()!;
    const proposal = buildProposal(
      { db: project.db, outlineDir: project.root, projectId: project.config.id },
      "propose_create_entity",
      { type: "character", name: "越权角色" },
      [],
      "创建实体「越权角色」（character）",
    );
    defaultProposalStore.set(proposal);

    const res = await probe(practice, { method: "POST", path: `/api/v1/proposal/${proposal.proposal_id}/confirm` });
    expect(res.status, "守卫先于 handler：不是 404 PROPOSAL_NOT_FOUND").toBe(400);
    expect(res.code).toBe("KIND_MISMATCH");
    expect(res.message).toBe(NOVEL_ONLY_MESSAGE);
    expect(defaultProposalStore.peek(proposal.proposal_id)).not.toBeNull();
  });

  it("练习工作区：不存在的 id 同样 400 KIND_MISMATCH（不是 404）", async () => {
    const practice = await startWorkspace("practice");
    const res = await probe(practice, { method: "POST", path: "/api/v1/proposal/nonexistent/confirm" });
    expect(res.status).toBe(400);
    expect(res.code).toBe("KIND_MISMATCH");
    expect(res.message).toBe(NOVEL_ONLY_MESSAGE);
  });

  it("小说工作区：同请求保持既有 404 PROPOSAL_NOT_FOUND（守卫不改写小说侧语义）", async () => {
    const novel = await startWorkspace("novel", novelOutline());
    const res = await probe(novel, { method: "POST", path: "/api/v1/proposal/nonexistent/confirm" });
    expect(res.status).toBe(404);
    expect(res.code).toBe("PROPOSAL_NOT_FOUND");
  });
});

describe("GET /project/export-novel 的工作区类型约束", () => {
  it("练习工作区 → 400 KIND_MISMATCH（不产包）", async () => {
    const practice = await startWorkspace("practice");
    const res = await probe(practice, { method: "GET", path: "/api/v1/project/export-novel" });
    expect(res.status).toBe(400);
    expect(res.code).toBe("KIND_MISMATCH");
    expect(res.message).toBe(NOVEL_ONLY_MESSAGE);
  });

  it("小说工作区：有可见章 → 200 zip；无可见章 → 400 VALIDATION_ERROR（既有行为不变）", async () => {
    const novel = await startWorkspace("novel", novelOutline());
    const okRes = await probe(novel, { method: "GET", path: "/api/v1/project/export-novel" });
    expect(okRes.status).toBe(200);
    expect(okRes.contentType).toBe("application/zip");

    const empty = await startWorkspace("novel", emptyOutline());
    const emptyRes = await probe(empty, { method: "GET", path: "/api/v1/project/export-novel" });
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.code).toBe("VALIDATION_ERROR");
  });
});

describe("PUT /project/config 的工作区类型约束", () => {
  it("练习工作区：出现 current_position / deduction_nodes（含 null / []）→ 400 KIND_MISMATCH", async () => {
    const practice = await startWorkspace("practice");
    const cases: { body: unknown; note: string }[] = [
      { body: { current_position: null }, note: "null 也是显式写" },
      { body: { current_position: "ch-1" }, note: "非空值" },
      { body: { deduction_nodes: [] }, note: "[] 也是显式写" },
      { body: { deduction_nodes: ["ch-1"] }, note: "非空数组" },
      { body: { name: "改名", current_position: null }, note: "混在同一请求里同样拒绝" },
    ];
    for (const item of cases) {
      const res = await probe(practice, { method: "PUT", path: "/api/v1/project/config", body: item.body });
      expect(res.status, item.note).toBe(400);
      expect(res.code, item.note).toBe("KIND_MISMATCH");
      expect(res.message, item.note).toBe(NOVEL_ONLY_MESSAGE);
    }
  });

  it("练习工作区：通用字段照常写入（盘上 name 更新，小说语义字段不被写上）", async () => {
    const practice = await startWorkspace("practice");
    const res = await probe(practice, {
      method: "PUT",
      path: "/api/v1/project/config",
      body: { name: "练习区改名", language: "en", backup_frequency_minutes: 30 },
    });
    expect(res.status).toBe(200);

    const dir = practice.project!.root;
    const onDisk = readProjectFile(dir)!;
    expect(onDisk.name).toBe("练习区改名");
    expect(onDisk.language).toBe("en");
    expect(onDisk.backup_frequency_minutes).toBe(30);
    expect(onDisk.kind).toBe("practice");
    expect(onDisk.current_position).toBeNull();
    expect(onDisk.deduction_nodes).toBeUndefined();
  });

  it("小说工作区：current_position / deduction_nodes 原行为不变（200）", async () => {
    const novel = await startWorkspace("novel", novelOutline());
    const res = await probe(novel, {
      method: "PUT",
      path: "/api/v1/project/config",
      body: { current_position: null, deduction_nodes: [] },
    });
    expect(res.status).toBe(200);
    const onDisk = readProjectFile(novel.project!.root)!;
    expect(onDisk.current_position).toBeNull();
    expect(onDisk.deduction_nodes).toEqual([]);
  });
});
