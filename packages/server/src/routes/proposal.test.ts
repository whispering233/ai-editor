// 提案路由测试（S7.5）：POST /api/v1/proposal/:proposalId/confirm | reject
// 覆盖：confirm 成功（无引用 create / 实体引用 update / 关系 remove / Delta 引用）、
// 快照过期（实体 updated_at 变化 / 实体软删 / 关系物理删 / 大纲节点 updated_at 变化 /
// 大纲节点软删 / Delta 级联软删 → 409 PROPOSAL_STALE，且提案被一次性移除）、
// 父容器引用（check: "exists"）只校验存在性：同父多提案顺序确认均 200 / 父仅版本变化仍 200 /
// 父软删仍 409 / move 目标父版本变化仍 200 而被移动节点版本变化仍 409、
// 404 PROPOSAL_NOT_FOUND（不存在）、409 PROPOSAL_PROJECT_MISMATCH（跨项目，提案保留）、
// 执行失败 → 500 INTERNAL_ERROR（幂等冲突，提案同样移除）、
// reject 成功移除 / 404 / 409 MISMATCH（reject 同校验）
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  createEntity,
  createRelation,
  deleteRelation,
  findOutlineNode,
  getDeltaRow,
  getEntity,
  getRelation,
  readOutlineFile,
  SCHEMA_VERSION,
  softDeleteEntity,
  updateEntity,
  updateOutlineNodeInfo,
  writeOutlineFile,
} from "@whispering233/ai-editor-db";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { defaultProposalStore } from "@whispering233/ai-editor-agent";
import {
  buildProposal,
  buildProposeMoveNode,
  buildProposeOutlineNode,
  buildProposeUpdateOutlineNode,
  refEntity,
  refOutlineNode,
  refRelation,
} from "@whispering233/ai-editor-tools";
import type { Proposal } from "@whispering233/ai-editor-tools";
import { errorHandler } from "../middleware/error.js";
import {
  closeProject,
  getCurrentProject,
  initProject,
  setCurrentProject,
} from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { proposalRoutes } from "./proposal.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "proposal-"));
  tmpDirs.push(dir);
  return dir;
}

/** 组装带中间件的测试 app（proposal 路由） */
function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/proposal", proposalRoutes);
  return app;
}

/** POST 辅助（proposal 端点无请求体） */
function postRequest(): RequestInit {
  return { method: "POST", headers: HOST_HEADERS };
}

/** 标准大纲树：卷 vol-1 → 章 ch-1 → 场景 sc-1（节点级 updated_at） */
function standardOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: "2026-08-01T10:00:00Z",
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: "2026-08-01T10:00:00Z",
            children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: "2026-08-01T10:00:00Z" }],
          },
        ],
      },
    ],
  };
}

/** 大纲树变体：ch-1 已软删（软删语义；outline_node 引用快照应 409 STALE；Delta 锚点仅章） */
function softDeletedChapterOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: "2026-08-01T10:00:00Z",
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: "2026-08-01T10:00:00Z",
            deleted: true,
            deleted_at: "2026-08-01T12:00:00Z",
            children: [
              {
                id: "sc-1",
                type: "scene",
                title: "场景一",
                updated_at: "2026-08-01T10:00:00Z",
              },
            ],
          },
        ],
      },
    ],
  };
}

/** 大纲树变体：ch-1 被物理移除（父容器引用应 409 STALE） */
function removedChapterOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: "2026-08-01T10:00:00Z",
        children: [],
      },
    ],
  };
}

/** open 项目 + 标准大纲树 + 角色实体 + 实体→场景 appears_in 关系，返回 { app, charId, relId } */
function seed(): { app: Hono; charId: string; relId: string } {
  const dir = makeTmpDir();
  setCurrentProject(initProject(dir));
  writeOutlineFile(dir, standardOutline());
  const project = getCurrentProject()!;
  const char = createEntity(project.db, { type: "character", name: "阿强", data: { status: "alive" } });
  const rel = createRelation(
    project.db,
    {
      sourceType: "character",
      sourceId: char.id,
      targetType: "outline_node",
      targetId: "sc-1",
      relationType: "appears_in",
    },
    project.root,
  );
  return { app: buildApp(), charId: char.id, relId: rel.id };
}

/** 当前项目工具上下文（buildProposal 绑定 project_id 用） */
function toolCtx() {
  const project = getCurrentProject()!;
  return { db: project.db, outlineDir: project.root, projectId: project.config.id };
}

/** sc-1 节点（findOutlineNode 查树取引用快照；避开 OutlineFileNode 联合类型的 children 索引） */
function sceneNode() {
  return findOutlineNode(readOutlineFile(getCurrentProject()!.root), "sc-1")!;
}

/** ch-1 节点（Delta 锚点仅章——卡片 1.2/1.5；引用快照口径同 sceneNode） */
function chapterNode() {
  return findOutlineNode(readOutlineFile(getCurrentProject()!.root), "ch-1")!;
}

/** 等待 ≥1ms：nowIso 为毫秒精度（atomic.ts），连续操作同毫秒时间戳相等会让快照比对误判通过 */
function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

/** POST confirm 辅助（返回 { status, body }） */
async function confirmProposal(
  app: Hono,
  proposalId: string,
): Promise<{
  status: number;
  body: {
    success: boolean;
    data?: { confirmed: true; result: Record<string, unknown> };
    error?: { code: string; message?: string };
  };
}> {
  const res = await app.request(`/api/v1/proposal/${proposalId}/confirm`, postRequest());
  return { status: res.status, body: (await res.json()) as { success: boolean; data?: { confirmed: true; result: Record<string, unknown> }; error?: { code: string; message?: string } } };
}

/** POST reject 辅助（返回 { status, body }） */
async function rejectProposal(
  app: Hono,
  proposalId: string,
): Promise<{ status: number; body: { success: boolean; data?: { rejected: true }; error?: { code: string; message?: string } } }> {
  const res = await app.request(`/api/v1/proposal/${proposalId}/reject`, postRequest());
  return { status: res.status, body: (await res.json()) as { success: boolean; data?: { rejected: true }; error?: { code: string; message?: string } } };
}

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-proposal-"));
  setCurrentProject(null);
  defaultProposalStore.clear(); // 仓为模块级单例（与调度同仓，S7.4），测试间隔离
});

afterEach(() => {
  const cur = getCurrentProject();
  if (cur !== null) {
    closeProject(cur);
    setCurrentProject(null);
  }
  defaultProposalStore.clear();
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ============ confirm 成功路径 ============

describe("POST /api/v1/proposal/:proposalId/confirm 成功", () => {
  it("无引用提案（propose_create_entity）→ 200 confirmed + 实体落库 + 仓内移除（一次性消费）", async () => {
    const { app } = await seed();
    const proposal = buildProposal(
      toolCtx(),
      "propose_create_entity",
      { type: "character", name: "李四" },
      [],
      "创建实体「李四」（character）",
    );
    defaultProposalStore.set(proposal);

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data?.confirmed).toBe(true);
    const newId = body.data?.result?.id;
    expect(String(newId)).toMatch(/^char-/);
    expect(getEntity(getCurrentProject()!.db, String(newId))).toMatchObject({ name: "李四", type: "character" });
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull(); // 确认后提案作废
  });

  it("实体引用提案（propose_update_entity）→ 200 + patches 生效 + updated_at 刷新", async () => {
    const { app, charId } = await seed();
    const before = getEntity(getCurrentProject()!.db, charId)!;
    const proposal = buildProposal(
      toolCtx(),
      "propose_update_entity",
      { entity_id: charId, patches: { status: "dead" } },
      [refEntity(before)],
      "更新实体「阿强」的 1 个字段",
    );
    defaultProposalStore.set(proposal);

    await tick(); // 确认执行时间戳严格晚于快照（毫秒精度，updated_at 变化断言防同毫秒相等）
    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(200);
    expect(body.data?.result?.id).toBe(charId);
    const after = getEntity(getCurrentProject()!.db, charId)!;
    expect(after.data).toMatchObject({ status: "dead" });
    expect(after.updated_at).not.toBe(before.updated_at);
  });

  it("关系引用提案（propose_remove_relation）→ 200 + 关系物理删除", async () => {
    const { app, relId } = await seed();
    const rel = getRelation(getCurrentProject()!.db, relId, getCurrentProject()!.root)!;
    const proposal = buildProposal(
      toolCtx(),
      "propose_remove_relation",
      { relation_id: relId },
      [refRelation(rel)],
      "移除关系",
    );
    defaultProposalStore.set(proposal);

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(200);
    expect(body.data?.result?.id).toBe(relId);
    expect(getRelation(getCurrentProject()!.db, relId, getCurrentProject()!.root)).toBeNull();
  });

  it("outline_node 引用提案（propose_add_delta）→ 200 + Delta 落库", async () => {
    const { app, charId } = await seed();
    const project = getCurrentProject()!;
    const proposal = buildProposal(
      toolCtx(),
      "propose_add_delta",
      { node_id: "ch-1", target_type: "character", target_id: charId, changes: [{ field: "alias", op: "set", to: "影" }] },
      [refOutlineNode(chapterNode()), refEntity(getEntity(project.db, charId)!)],
      "为节点「第一章」追加 1 项属性变更",
    );
    defaultProposalStore.set(proposal);

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(200);
    expect(String(body.data?.result?.id)).toMatch(/^delta-/);
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull();
  });

  it("propose_update_outline_node → 200 + result_summary 进 data（浅合并，其余 data 字段保留）", async () => {
    const { app } = await seed();
    updateOutlineNodeInfo(getCurrentProject()!.root, "ch-1", { data: { status: "revision", tags: ["主线"] } }, "2026-08-01T10:00:00Z");
    const proposal = buildProposeUpdateOutlineNode(toolCtx(), { node_id: "ch-1", patches: { result_summary: "主角拿到断剑" } });
    defaultProposalStore.set(proposal);

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(200);
    expect(body.data?.result?.id).toBe("ch-1");
    expect(findOutlineNode(readOutlineFile(getCurrentProject()!.root), "ch-1")!.data).toEqual({
      status: "revision",
      tags: ["主线"],
      result_summary: "主角拿到断剑",
    });
  });
});

// ============ 快照过期（存在性 + updated_at 任一失败 → 409 PROPOSAL_STALE） ============

describe("confirm 快照重校验 → 409 PROPOSAL_STALE", () => {
  it("实体 updated_at 变化（确认前被手动编辑）→ 409 + 提案移除", async () => {
    const { app, charId } = await seed();
    const before = getEntity(getCurrentProject()!.db, charId)!;
    const proposal = buildProposal(
      toolCtx(),
      "propose_update_entity",
      { entity_id: charId, patches: { status: "dead" } },
      [refEntity(before)],
      "更新实体",
    );
    defaultProposalStore.set(proposal);
 // 入仓后手动编辑实体：updated_at 刷新，快照断裂
    await tick(); // 确保编辑时间戳严格晚于快照（毫秒精度，防同毫秒相等误判）
    updateEntity(getCurrentProject()!.db, charId, { data: { status: "wounded" } });

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull(); // 终态即消费
  });

  it("引用实体被软删 → 409 PROPOSAL_STALE", async () => {
    const { app, charId } = await seed();
    const before = getEntity(getCurrentProject()!.db, charId)!;
    const proposal = buildProposal(
      toolCtx(),
      "propose_delete_entity",
      { entity_id: charId },
      [refEntity(before)],
      "删除实体",
    );
    defaultProposalStore.set(proposal);
 // 入仓后实体被软删（getEntity 过滤软删 → 不存在）
    softDeleteEntity(getCurrentProject()!.db, charId, "2026-08-02T10:00:00Z");

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("引用关系被物理删除 → 409 PROPOSAL_STALE", async () => {
    const { app, relId } = await seed();
    const rel = getRelation(getCurrentProject()!.db, relId, getCurrentProject()!.root)!;
    const proposal = buildProposal(
      toolCtx(),
      "propose_remove_relation",
      { relation_id: relId },
      [refRelation(rel)],
      "移除关系",
    );
    defaultProposalStore.set(proposal);
    deleteRelation(getCurrentProject()!.db, relId);

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("大纲节点 updated_at 变化（节点级快照）→ 409 PROPOSAL_STALE", async () => {
    const { app, charId } = await seed();
    const proposal = buildProposal(
      toolCtx(),
      "propose_add_delta",
      { node_id: "ch-1", target_type: "character", target_id: charId, changes: [{ field: "alias", op: "set", to: "影" }] },
      [refOutlineNode(chapterNode()), refEntity(getEntity(getCurrentProject()!.db, charId)!)],
      "为节点追加变更",
    );
    defaultProposalStore.set(proposal);
 // 入仓后节点信息被编辑：节点级 updated_at 刷新
    updateOutlineNodeInfo(getCurrentProject()!.root, "ch-1", { title: "第一章（改）" }, "2026-08-02T10:00:00Z");

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("propose_update_outline_node：节点 updated_at 变化 → 409 PROPOSAL_STALE（既有冲突码）", async () => {
    const { app } = await seed();
    const proposal = buildProposeUpdateOutlineNode(toolCtx(), { node_id: "ch-1", patches: { result_summary: "实际摘要" } });
    defaultProposalStore.set(proposal);
 // 入仓后节点被编辑（标题改动推进节点级 updated_at）
    updateOutlineNodeInfo(getCurrentProject()!.root, "ch-1", { title: "第一章（改）" }, "2026-08-02T10:00:00Z");

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("大纲节点被软删 → 409 PROPOSAL_STALE", async () => {
    const { app, charId } = await seed();
    const proposal = buildProposal(
      toolCtx(),
      "propose_add_delta",
      { node_id: "ch-1", target_type: "character", target_id: charId, changes: [{ field: "alias", op: "set", to: "影" }] },
      [refOutlineNode(chapterNode()), refEntity(getEntity(getCurrentProject()!.db, charId)!)],
      "为节点追加变更",
    );
    defaultProposalStore.set(proposal);
    writeOutlineFile(getCurrentProject()!.root, softDeletedChapterOutline()); // ch-1 标 deleted

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("引用 Delta 被级联软删（目标实体软删联动）→ 409 PROPOSAL_STALE", async () => {
    const { app, charId } = await seed();
    const project = getCurrentProject()!;
 // 先造一条 Delta 记录作为引用对象（delta_records 自身 updated_at 快照）
    const refsProposal = buildProposal(
      toolCtx(),
      "propose_add_delta",
      { node_id: "ch-1", target_type: "character", target_id: charId, changes: [{ field: "alias", op: "set", to: "影" }] },
      [refOutlineNode(chapterNode()), refEntity(getEntity(project.db, charId)!)],
      "先执行一次",
    );
    defaultProposalStore.set(refsProposal);
    const { body } = await confirmProposal(app, refsProposal.proposal_id);
    const deltaId = String(body.data?.result?.id);
    expect(deltaId).toMatch(/^delta-/);
 // 手构造带 kind=delta 引用的提案（S6.6 现无工具产出该 kind，仍须支持—— 四类引用）；
 // updated_at 取刚插入行的真实值（confirm 结果不含 updated_at，读库取准）
    const deltaProposal: Proposal = {
      ...buildProposal(
        toolCtx(),
        "propose_add_delta",
        { node_id: "ch-1", target_type: "character", target_id: charId, changes: [{ field: "alias", op: "set", to: "影" }] },
        [],
        "带 delta 引用",
      ),
      references: [{ kind: "delta", id: deltaId, updated_at: getDeltaRow(project.db, deltaId)!.updated_at }],
    };
    defaultProposalStore.set(deltaProposal);
 // 入仓后目标实体软删 → 级联软删其 Delta→ 引用记录消失
    softDeleteEntity(project.db, charId, "2026-08-02T10:00:00Z");

    const { status, body: staleBody } = await confirmProposal(app, deltaProposal.proposal_id);
    expect(status).toBe(409);
    expect(staleBody.error?.code).toBe("PROPOSAL_STALE");
  });
});

// ============ 父容器引用（check: "exists"）：同父多提案不互相误判 ============

describe("confirm 父容器引用（check: \"exists\"）", () => {
  it("同父两个新建提案顺序确认均 200（父 updated_at 已被第一个确认推进）", async () => {
    const { app } = await seed();
    const root = getCurrentProject()!.root;
    const parentBefore = findOutlineNode(readOutlineFile(root), "vol-1")!.updated_at;
    const first = buildProposeOutlineNode(toolCtx(), { type: "chapter", title: "第二章", parent_id: "vol-1" });
    const second = buildProposeOutlineNode(toolCtx(), { type: "chapter", title: "第三章", parent_id: "vol-1" });
 // 父容器引用带 check:"exists"（updated_at 仍照写，确认时忽略）
    expect(first.references).toEqual([
      { kind: "outline_node", id: "vol-1", updated_at: parentBefore, check: "exists" },
    ]);
    defaultProposalStore.set(first);
    defaultProposalStore.set(second);

    const firstResult = await confirmProposal(app, first.proposal_id);
    expect(firstResult.status).toBe(200);
 // 第一个确认的落树推进了父节点版本戳——旧的按版本比对会在这里把第二个提案误判为过期
    expect(findOutlineNode(readOutlineFile(root), "vol-1")!.updated_at).not.toBe(parentBefore);

    const secondResult = await confirmProposal(app, second.proposal_id);
    expect(secondResult.status).toBe(200);
    const tree = readOutlineFile(root);
    expect(findOutlineNode(tree, String(secondResult.body.data?.result?.id))).toBeDefined();
    const vol1 = findOutlineNode(tree, "vol-1") as { children?: { title: string }[] };
    expect(vol1.children!.map((c) => c.title)).toEqual(["第一章", "第二章", "第三章"]);
  });

  it("exists 父引用在父仅 updated_at 变化时仍 200", async () => {
    const { app } = await seed();
    const root = getCurrentProject()!.root;
    const proposal = buildProposeOutlineNode(toolCtx(), { type: "scene", title: "场景二", parent_id: "ch-1" });
    defaultProposalStore.set(proposal);
 // 入仓后父节点被改名：节点级 updated_at 刷新，但父容器引用只校验存在性
    await tick();
    updateOutlineNodeInfo(root, "ch-1", { title: "第一章（改）" }, "2026-08-02T10:00:00Z");

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(200);
    expect(findOutlineNode(readOutlineFile(root), String(body.data?.result?.id))).toBeDefined();
  });

  it("exists 父引用在父被软删时仍 409 PROPOSAL_STALE", async () => {
    const { app } = await seed();
    const proposal = buildProposeOutlineNode(toolCtx(), { type: "scene", title: "场景二", parent_id: "ch-1" });
    defaultProposalStore.set(proposal);
    writeOutlineFile(getCurrentProject()!.root, softDeletedChapterOutline()); // ch-1 标 deleted

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull(); // 终态即消费
  });

  it("exists 父引用在父节点被物理移除时仍 409 PROPOSAL_STALE", async () => {
    const { app } = await seed();
    const proposal = buildProposeOutlineNode(toolCtx(), { type: "scene", title: "场景二", parent_id: "ch-1" });
    defaultProposalStore.set(proposal);
    writeOutlineFile(getCurrentProject()!.root, removedChapterOutline());

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("move 目标父用存在性引用（父版本变化仍 200）；被移动节点自身版本变化仍 409", async () => {
    const { app } = await seed();
    const root = getCurrentProject()!.root;
    const parentProposal = buildProposeMoveNode(toolCtx(), { node_id: "sc-1", parent_id: "ch-1", order: 0 });
    defaultProposalStore.set(parentProposal);
 // 入仓后目标父被改名：目标父版本变化不得阻拦移动
    await tick();
    updateOutlineNodeInfo(root, "ch-1", { title: "第一章（改）" }, "2026-08-02T10:00:00Z");

    const parentResult = await confirmProposal(app, parentProposal.proposal_id);
    expect(parentResult.status).toBe(200);
    expect(parentResult.body.data?.result?.id).toBe("sc-1");

    const nodeProposal = buildProposeMoveNode(toolCtx(), { node_id: "sc-1", parent_id: "ch-1", order: 0 });
    defaultProposalStore.set(nodeProposal);
 // 入仓后被移动节点自身被改名：版本快照断裂 → STALE
    await tick();
    updateOutlineNodeInfo(root, "sc-1", { title: "场景一（改）" }, "2026-08-03T10:00:00Z");

    const nodeResult = await confirmProposal(app, nodeProposal.proposal_id);
    expect(nodeResult.status).toBe(409);
    expect(nodeResult.body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("两个 move 提案移入同一目标父顺序确认均 200", async () => {
    const { app } = await seed();
    const root = getCurrentProject()!.root;
    const tree = standardOutline();
    tree.children![0].children!.push({
      id: "ch-2",
      type: "chapter",
      title: "第二章",
      updated_at: "2026-08-01T10:00:00Z",
      children: [
        { id: "sc-2", type: "scene", title: "场景二", updated_at: "2026-08-01T10:00:00Z" },
        { id: "sc-3", type: "scene", title: "场景三", updated_at: "2026-08-01T10:00:00Z" },
      ],
    });
    writeOutlineFile(root, tree);
    const first = buildProposeMoveNode(toolCtx(), { node_id: "sc-2", parent_id: "ch-1", order: 0 });
    const second = buildProposeMoveNode(toolCtx(), { node_id: "sc-3", parent_id: "ch-1", order: 0 });
    defaultProposalStore.set(first);
    defaultProposalStore.set(second);

    expect((await confirmProposal(app, first.proposal_id)).status).toBe(200);
    expect((await confirmProposal(app, second.proposal_id)).status).toBe(200);
    const ch1 = findOutlineNode(readOutlineFile(root), "ch-1") as { children?: { id: string }[] };
    expect(ch1.children!.map((child) => child.id).sort()).toEqual(["sc-1", "sc-2", "sc-3"]);
  });
});

// ============ 404 / 409 MISMATCH ============

describe("confirm 不存在 / 跨项目", () => {
  it("proposal_id 不存在 → 404 PROPOSAL_NOT_FOUND", async () => {
    const { app } = await seed();
    const { status, body } = await confirmProposal(app, "prop-nonexistent");
    expect(status).toBe(404);
    expect(body.error?.code).toBe("PROPOSAL_NOT_FOUND");
  });

  it("提案属于其他项目 → 409 PROPOSAL_PROJECT_MISMATCH（防御性，且不误删他项目提案）", async () => {
    const { app } = await seed();
    const proposal = buildProposal(
      toolCtx(),
      "propose_create_entity",
      { type: "character", name: "外人" },
      [],
      "他项目提案",
    );
    proposal.project_id = "proj-other"; // 篡改项目绑定模拟跨项目
    defaultProposalStore.set(proposal);

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_PROJECT_MISMATCH");
    expect(defaultProposalStore.peek(proposal.proposal_id)).not.toBeNull(); // 跨项目不消费
  });
});

// ============ 执行失败（快照通过但落库冲突） ============

describe("confirm 执行失败", () => {
  it("关系已存在（幂等冲突）→ 500 INTERNAL_ERROR + 提案移除", async () => {
    const { app, charId } = await seed();
    const project = getCurrentProject()!;
 // 引用端点快照仍新鲜（char 未变、sc-1 未变），但同三元组关系已存在
    const char = getEntity(project.db, charId)!;
    const proposal = buildProposal(
      toolCtx(),
      "propose_add_relation",
      {
        source_type: "character",
        source_id: charId,
        target_type: "outline_node",
        target_id: "sc-1",
        relation_type: "appears_in",
      },
      [refEntity(char), refOutlineNode(sceneNode())],
      "新增关系（重复）",
    );
    defaultProposalStore.set(proposal);

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(500);
    expect(body.error?.code).toBe("INTERNAL_ERROR");
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull(); // 终态即消费（文件头注释）
  });
});

// ============ reject ============

describe("POST /api/v1/proposal/:proposalId/reject", () => {
  it("存在且同项目 → 200 { rejected: true } + 仓内移除", async () => {
    const { app } = await seed();
    const proposal = buildProposal(
      toolCtx(),
      "propose_create_entity",
      { type: "character", name: "不要了" },
      [],
      "待拒绝提案",
    );
    defaultProposalStore.set(proposal);

    const res = await app.request(`/api/v1/proposal/${proposal.proposal_id}/reject`, postRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; data: { rejected: true } };
    expect(body).toEqual({ success: true, data: { rejected: true } });
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull();
  });

  it("proposal_id 不存在 → 404 PROPOSAL_NOT_FOUND", async () => {
    const { app } = await seed();
    const { status, body } = await rejectProposal(app, "prop-nonexistent");
    expect(status).toBe(404);
    expect(body.error?.code).toBe("PROPOSAL_NOT_FOUND");
  });

  it("提案属于其他项目 → 409 PROPOSAL_PROJECT_MISMATCH（reject 同 confirm 校验）", async () => {
    const { app } = await seed();
    const proposal = buildProposal(
      toolCtx(),
      "propose_create_entity",
      { type: "character", name: "外人" },
      [],
      "他项目提案",
    );
    proposal.project_id = "proj-other";
    defaultProposalStore.set(proposal);

    const { status, body } = await rejectProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_PROJECT_MISMATCH");
    expect(defaultProposalStore.peek(proposal.proposal_id)).not.toBeNull(); // 跨项目不消费
  });
});
