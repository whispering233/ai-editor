import { describe, expect, it } from "vitest";
import type { Hono } from "hono";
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
import { getCurrentProject } from "../project-context.js";
import { createTestApp, createTestBook, HOST_HEADERS, projectCycle } from "../test-support/index.js";
import { proposalRoutes } from "./proposal.js";

const cycle = projectCycle();
const app = createTestApp({ path: "/api/v1/proposal", routes: proposalRoutes });

function postRequest(): RequestInit {
  return { method: "POST", headers: HOST_HEADERS };
}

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

function seed(): { app: Hono; charId: string; relId: string } {
  const project = cycle.open(createTestBook({ outline: standardOutline() }));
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
  return { app, charId: char.id, relId: rel.id };
}

function toolCtx() {
  const project = getCurrentProject()!;
  return { db: project.db, outlineDir: project.root, projectId: project.config.id };
}

function sceneNode() {
  return findOutlineNode(readOutlineFile(getCurrentProject()!.root), "sc-1")!;
}

function chapterNode() {
  return findOutlineNode(readOutlineFile(getCurrentProject()!.root), "ch-1")!;
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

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

async function rejectProposal(
  app: Hono,
  proposalId: string,
): Promise<{ status: number; body: { success: boolean; data?: { rejected: true }; error?: { code: string; message?: string } } }> {
  const res = await app.request(`/api/v1/proposal/${proposalId}/reject`, postRequest());
  return { status: res.status, body: (await res.json()) as { success: boolean; data?: { rejected: true }; error?: { code: string; message?: string } } };
}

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
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull();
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

    await tick();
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
    await tick();
    updateEntity(getCurrentProject()!.db, charId, { data: { status: "wounded" } });

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull();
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
    updateOutlineNodeInfo(getCurrentProject()!.root, "ch-1", { title: "第一章（改）" }, "2026-08-02T10:00:00Z");

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("propose_update_outline_node：节点 updated_at 变化 → 409 PROPOSAL_STALE（既有冲突码）", async () => {
    const { app } = await seed();
    const proposal = buildProposeUpdateOutlineNode(toolCtx(), { node_id: "ch-1", patches: { result_summary: "实际摘要" } });
    defaultProposalStore.set(proposal);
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
    writeOutlineFile(getCurrentProject()!.root, softDeletedChapterOutline());

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
  });

  it("引用 Delta 被级联软删（目标实体软删联动）→ 409 PROPOSAL_STALE", async () => {
    const { app, charId } = await seed();
    const project = getCurrentProject()!;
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
    softDeleteEntity(project.db, charId, "2026-08-02T10:00:00Z");

    const { status, body: staleBody } = await confirmProposal(app, deltaProposal.proposal_id);
    expect(status).toBe(409);
    expect(staleBody.error?.code).toBe("PROPOSAL_STALE");
  });
});

describe("confirm 父容器引用（check: \"exists\"）", () => {
  it("同父两个新建提案顺序确认均 200（父 updated_at 已被第一个确认推进）", async () => {
    const { app } = await seed();
    const root = getCurrentProject()!.root;
    const parentBefore = findOutlineNode(readOutlineFile(root), "vol-1")!.updated_at;
    const first = buildProposeOutlineNode(toolCtx(), { type: "chapter", title: "第二章", parent_id: "vol-1" });
    const second = buildProposeOutlineNode(toolCtx(), { type: "chapter", title: "第三章", parent_id: "vol-1" });
    expect(first.references).toEqual([
      { kind: "outline_node", id: "vol-1", updated_at: parentBefore, check: "exists" },
    ]);
    defaultProposalStore.set(first);
    defaultProposalStore.set(second);

    const firstResult = await confirmProposal(app, first.proposal_id);
    expect(firstResult.status).toBe(200);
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
    writeOutlineFile(getCurrentProject()!.root, softDeletedChapterOutline());

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_STALE");
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull();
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
    await tick();
    updateOutlineNodeInfo(root, "ch-1", { title: "第一章（改）" }, "2026-08-02T10:00:00Z");

    const parentResult = await confirmProposal(app, parentProposal.proposal_id);
    expect(parentResult.status).toBe(200);
    expect(parentResult.body.data?.result?.id).toBe("sc-1");

    const nodeProposal = buildProposeMoveNode(toolCtx(), { node_id: "sc-1", parent_id: "ch-1", order: 0 });
    defaultProposalStore.set(nodeProposal);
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
    proposal.project_id = "proj-other";
    defaultProposalStore.set(proposal);

    const { status, body } = await confirmProposal(app, proposal.proposal_id);
    expect(status).toBe(409);
    expect(body.error?.code).toBe("PROPOSAL_PROJECT_MISMATCH");
    expect(defaultProposalStore.peek(proposal.proposal_id)).not.toBeNull();
  });
});

describe("confirm 执行失败", () => {
  it("关系已存在（幂等冲突）→ 500 INTERNAL_ERROR + 提案移除", async () => {
    const { app, charId } = await seed();
    const project = getCurrentProject()!;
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
    expect(defaultProposalStore.peek(proposal.proposal_id)).toBeNull();
  });
});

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
    expect(defaultProposalStore.peek(proposal.proposal_id)).not.toBeNull();
  });
});
