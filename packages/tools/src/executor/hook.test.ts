import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@whispering233/ai-editor-db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@whispering233/ai-editor-db")>();
  return { ...actual, createRelation: vi.fn(actual.createRelation) };
});

import type { OutlineFileTree, RelationRecord } from "@whispering233/ai-editor-shared";
import {
  computeState,
  createEntity,
  createRelation,
  getEntity,
  insertDelta,
  listDeltasByTarget,
  listRelations,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import { writeOutlineFile } from "@whispering233/ai-editor-db";
import { buildProposal } from "../proposal/types.js";
import { executeAbandonHook, executeAdvanceHook, executeResolveHook } from "./hook.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-exec-hook-");

beforeEach(() => {
  vi.mocked(createRelation).mockClear();
});

const T0 = "2026-08-01T10:00:00Z";

function seedOutlineTree(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: 1,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: T0,
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: T0,
            children: [
              { id: "sc-1", type: "scene", title: "场景一", updated_at: T0 },
              { id: "sc-2", type: "scene", title: "场景二", updated_at: T0 },
            ],
          },
          { id: "ch-2", type: "chapter", title: "第二章", updated_at: T0 },
          { id: "ch-3", type: "chapter", title: "第三章", updated_at: T0 },
        ],
      },
    ],
  };
}

function makeHook(name: string, data: Record<string, unknown> = {}): string {
  return createEntity(temp.db, { type: "hook", name, data }).id;
}

function hookRelations(hookId: string): RelationRecord[] {
  return listRelations(temp.db, { targetType: "hook", targetId: hookId }, 3, temp.dir).relations;
}

function hookDeltas(hookId: string) {
  return listDeltasByTarget(temp.db, hookId, temp.dir);
}

function advanceProposal(hookId: string, nodeId: string, description = "主角发现了玉佩的秘密") {
  return buildProposal(temp.ctx, "propose_advance_hook", { hook_id: hookId, node_id: nodeId, description }, [], "推进伏笔");
}

function resolveProposal(hookId: string, nodeId: string, description = "在第 45 章揭示主角是转世仙尊") {
  return buildProposal(temp.ctx, "propose_resolve_hook", { hook_id: hookId, node_id: nodeId, description }, [], "回收伏笔");
}

function abandonProposal(hookId: string, description = "设定变更，放弃这条线") {
  return buildProposal(temp.ctx, "propose_abandon_hook", { hook_id: hookId, description }, [], "废弃伏笔");
}

describe("advance_hook（复合写：delta + advances 一次提交）", () => {
  it("写路径：delta 记 status（op=set，to=progressing）+ advances 关系，description 取 args.description", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜", { status: "planted" });
    const result = executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1", "第 12 章发现玉佩"));
    expect(result.id).toMatch(/^rel-/);
    const deltas = hookDeltas(hookId);
    expect(deltas).toHaveLength(1);
    expect(deltas[0]).toMatchObject({
      nodeId: "ch-1",
      targetType: "hook",
      targetId: hookId,
      changes: [{ field: "status", op: "set", to: "progressing" }],
      description: "第 12 章发现玉佩",
    });
    const relations = hookRelations(hookId);
    expect(relations).toHaveLength(1);
    expect(relations[0]).toMatchObject({ sourceType: "outline_node", sourceId: "ch-1", targetId: hookId, relationType: "advances" });
    expect(getEntity(temp.db, hookId)!.data.status).toBe("progressing");
  });

  it("data.status 缺失 → 推进正常且 delta 为 op=set（创建即埋设，终态守卫不拦截）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("无状态伏笔");
    executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    expect(hookDeltas(hookId)[0].changes).toEqual([{ field: "status", op: "set", to: "progressing" }]);
    expect(getEntity(temp.db, hookId)!.data.status).toBe("progressing");
  });

  it("幂等：同 (node_id, hook_id, advances) 重复调用 → 返回已有 id + duplicated，delta/relation 均不重复写", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    const first = executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    const second = executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    expect(second).toEqual({ id: first.id, duplicated: true });
    expect(hookDeltas(hookId)).toHaveLength(1);
    expect(hookRelations(hookId)).toHaveLength(1);
  });

  it("不同节点推进 → 正常新增（每次推进各记一条 delta + advances）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-2"));
    expect(hookDeltas(hookId)).toHaveLength(2);
    expect(hookRelations(hookId).map((r) => r.sourceId)).toEqual(["ch-1", "ch-2"]);
  });

  it("同 hook 两次不同节点推进 → 两条 delta 均 op=set，重放无 conflicts（验收）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-2"));
    expect(hookDeltas(hookId).map((d) => d.changes)).toEqual([
      [{ field: "status", op: "set", to: "progressing" }],
      [{ field: "status", op: "set", to: "progressing" }],
    ]);
    const result = computeState(temp.db, temp.dir, { targetType: "hook", targetId: hookId, atNodeId: "ch-2" });
    expect(result!.state.status).toBe("progressing");
    expect(result!.appliedDeltas.map((d) => d.nodeId)).toEqual(["ch-1", "ch-2"]);
    expect(result!.appliedDeltas.every((d) => d.skipped === undefined)).toBe(true);
    expect(result!.conflicts).toEqual([]);
  });

  it("多次转移（推进 → 回收）后重放无 conflicts，且中间章回看为当时状态（验收）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    executeResolveHook(temp.ctx, resolveProposal(hookId, "ch-2"));
    const atEnd = computeState(temp.db, temp.dir, { targetType: "hook", targetId: hookId, atNodeId: "ch-3" });
    expect(atEnd!.state.status).toBe("resolved");
    expect(atEnd!.appliedDeltas.map((d) => d.nodeId)).toEqual(["ch-1", "ch-2"]);
    expect(atEnd!.conflicts).toEqual([]);
    const midway = computeState(temp.db, temp.dir, { targetType: "hook", targetId: hookId, atNodeId: "ch-1" });
    expect(midway!.state.status).toBe("progressing");
    expect(midway!.conflicts).toEqual([]);
  });

  it("已知边界：at_node 落在首次转移之前 → 返回最新值（基座即 data，属已知近似）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-2"));
    const before = computeState(temp.db, temp.dir, { targetType: "hook", targetId: hookId, atNodeId: "ch-1" });
    expect(before!.state.status).toBe("progressing");
    expect(before!.appliedDeltas).toEqual([]);
    expect(before!.conflicts).toEqual([]);
  });

  it("终态守卫：resolved/abandoned 伏笔不可再推进", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const resolved = makeHook("已回收", { status: "resolved" });
    const abandoned = makeHook("已废弃", { status: "abandoned" });
    expect(() => executeAdvanceHook(temp.ctx, advanceProposal(resolved, "ch-1"))).toThrow(/已处于终态 resolved/);
    expect(() => executeAdvanceHook(temp.ctx, advanceProposal(abandoned, "ch-1"))).toThrow(/已处于终态 abandoned/);
  });

  it("生命周期链：advance → resolve 后 data.status 已同步为 resolved → 再 advance 抛终态错误（必须改）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    expect(getEntity(temp.db, hookId)!.data.status).toBe("progressing");
    executeResolveHook(temp.ctx, resolveProposal(hookId, "ch-2"));
    expect(getEntity(temp.db, hookId)!.data.status).toBe("resolved");
    expect(() => executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-3"))).toThrow(/已处于终态 resolved/);
    const again = executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    expect(again.duplicated).toBe(true);
    expect(getEntity(temp.db, hookId)!.data.status).toBe("resolved");
  });

  it("伏笔不存在/非 hook/节点不存在/节点非章 → 抛错", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    expect(() => executeAdvanceHook(temp.ctx, advanceProposal("hook-999", "ch-1"))).toThrow(/伏笔不存在或已软删/);
    const char = makeHook("我是人物", { role: "主角" });
    temp.db.prepare("UPDATE entities SET type = 'character' WHERE id = ?").run(char);
    expect(() => executeAdvanceHook(temp.ctx, advanceProposal(char, "ch-1"))).toThrow(/伏笔不存在或已软删/);
    const hookId = makeHook("正常伏笔");
    expect(() => executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-999"))).toThrow(/大纲节点不存在或已软删/);
    expect(() => executeAdvanceHook(temp.ctx, advanceProposal(hookId, "sc-1"))).toThrow(/伏笔锚点须为章/);
    expect(() => executeResolveHook(temp.ctx, resolveProposal(hookId, "vol-1"))).toThrow(/伏笔锚点须为章/);
  });
});

describe("resolve_hook（复合写：delta + resolves 一次提交）", () => {
  it("写路径：delta 记 status → resolved + resolves 关系", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜", { status: "progressing" });
    const result = executeResolveHook(temp.ctx, resolveProposal(hookId, "ch-2", "揭示主角是转世仙尊"));
    expect(result.id).toMatch(/^rel-/);
    expect(hookDeltas(hookId)[0]).toMatchObject({
      nodeId: "ch-2",
      changes: [{ field: "status", op: "set", to: "resolved" }],
      description: "揭示主角是转世仙尊",
    });
    expect(hookRelations(hookId)[0]).toMatchObject({ sourceId: "ch-2", relationType: "resolves" });
    expect(getEntity(temp.db, hookId)!.data.status).toBe("resolved");
  });

  it("幂等：同 (node_id, hook_id, resolves) 重复调用 → 返回已有 id，不重复写", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    const first = executeResolveHook(temp.ctx, resolveProposal(hookId, "ch-2"));
    const second = executeResolveHook(temp.ctx, resolveProposal(hookId, "ch-2"));
    expect(second).toEqual({ id: first.id, duplicated: true });
    expect(hookDeltas(hookId)).toHaveLength(1);
    expect(hookRelations(hookId)).toHaveLength(1);
  });

  it("终态守卫：abandoned 伏笔不可回收", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("已废弃", { status: "abandoned" });
    expect(() => executeResolveHook(temp.ctx, resolveProposal(hookId, "ch-2"))).toThrow(/已处于终态 abandoned/);
  });
});

describe("abandon_hook（复合写：仅 delta 记 status=abandoned；无 node_id → 锚定 current_position/树末章）", () => {
  it("写路径：delta 锚定 current_position 章节点，无 relation 插入", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    writeProjectFile(temp.dir, { id: "proj-test", name: "测试", language: "zh", prompt: "", schema_version: 1, current_position: "ch-1", created_at: T0, updated_at: T0 });
    const hookId = makeHook("身世之谜", { status: "progressing" });
    const result = executeAbandonHook(temp.ctx, abandonProposal(hookId, "设定变更，放弃"));
    expect(result.id).toMatch(/^delta-/);
    expect(hookDeltas(hookId)[0]).toMatchObject({
      nodeId: "ch-1",
      changes: [{ field: "status", op: "set", to: "abandoned" }],
      description: "设定变更，放弃",
    });
    expect(hookRelations(hookId)).toHaveLength(0);
    expect(getEntity(temp.db, hookId)!.data.status).toBe("abandoned");
  });

  it("current_position 未设置 → 退化锚定树末章", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    executeAbandonHook(temp.ctx, abandonProposal(hookId));
    expect(hookDeltas(hookId)[0].nodeId).toBe("ch-3");
  });

  it("current_position 为存量场景值（锚点仅章前数据）→ 不采用，退化锚定树末章", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    writeProjectFile(temp.dir, { id: "proj-test", name: "测试", language: "zh", prompt: "", schema_version: 1, current_position: "sc-2", created_at: T0, updated_at: T0 });
    const hookId = makeHook("身世之谜");
    executeAbandonHook(temp.ctx, abandonProposal(hookId));
    expect(hookDeltas(hookId)[0].nodeId).toBe("ch-3");
  });

  it("大纲无章 → 抛错（无锚点不可记录）", () => {
    writeOutlineFile(temp.dir, {
      id: "root",
      type: "root",
      schema_version: 1,
      children: [{ id: "vol-1", type: "volume", title: "空卷", updated_at: T0 }],
    });
    const hookId = makeHook("身世之谜");
    expect(() => executeAbandonHook(temp.ctx, abandonProposal(hookId))).toThrow(/大纲无可用章节/);
  });

  it("幂等：已存在 to=abandoned 的 delta → 返回已有 id，不重复写", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    const first = executeAbandonHook(temp.ctx, abandonProposal(hookId));
    const second = executeAbandonHook(temp.ctx, abandonProposal(hookId));
    expect(second).toEqual({ id: first.id, duplicated: true });
    expect(hookDeltas(hookId)).toHaveLength(1);
  });

  it("幂等判定精确：非 status 字段的 to=abandoned delta 不误命中", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    insertDelta(temp.db, {
      nodeId: "ch-1",
      targetType: "hook",
      targetId: hookId,
      changes: [{ field: "category", op: "update", from: "main", to: "abandoned" }],
      description: "分类调整",
    });
    const result = executeAbandonHook(temp.ctx, abandonProposal(hookId));
    expect(result.id).toMatch(/^delta-/);
    expect(result.duplicated).toBeUndefined();
    expect(hookDeltas(hookId)).toHaveLength(2);
    expect(hookDeltas(hookId)[1].changes).toEqual([{ field: "status", op: "set", to: "abandoned" }]);
    const again = executeAbandonHook(temp.ctx, abandonProposal(hookId));
    expect(again.duplicated).toBe(true);
    expect(hookDeltas(hookId)).toHaveLength(2);
  });

  it("终态守卫：resolved 伏笔不可废弃", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("已回收", { status: "resolved" });
    expect(() => executeAbandonHook(temp.ctx, abandonProposal(hookId))).toThrow(/已处于终态 resolved/);
  });
});

describe("复合写原子性", () => {
  it("delta 插入后 relation 插入抛错 → 整体回滚：delta 与 relation 均不落库", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    vi.mocked(createRelation).mockImplementationOnce(() => {
      throw new Error("模拟 relation 写入失败");
    });
    expect(() => executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"))).toThrow(/模拟 relation 写入失败/);
    expect(hookDeltas(hookId)).toHaveLength(0);
    expect(hookRelations(hookId)).toHaveLength(0);
    expect(getEntity(temp.db, hookId)!.data.status).toBeUndefined();
    const result = executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    expect(hookDeltas(hookId)).toHaveLength(1);
    expect(result.id).toMatch(/^rel-/);
  });
});

describe("signal", () => {
  it("执行类是短同步事务，无 signal 参数（中止检查由确认路由承担）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const hookId = makeHook("身世之谜");
    const result = executeAdvanceHook(temp.ctx, advanceProposal(hookId, "ch-1"));
    expect(hookDeltas(hookId)).toHaveLength(1);
    expect(result.id).toBeDefined();
  });
});
