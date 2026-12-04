// Delta 路由测试（S5.3）：POST 追加 / GET /node/:nodeId / POST /compute
// 覆盖：201 ok 包裹与 applied 全字段、order 全局单调递增、空 changes/非法 op/per-op 缺必填（400，
// 四 op 全表驱动）、触发节点前置校验（404 OUTLINE_NODE_NOT_FOUND，防死记录，含软删）、
// **触发节点仅章（400 VALIDATION_ERROR，卷/场景；卡片 1.2）**、
// S13.3 target_type 白名单（outline_node/未知类型 → 400 VALIDATION_ERROR；character → 201 回归）、
// GET 可见性（软删触发节点 → 空数组）与 order 升序、
// compute 章序前缀累积（跨章累积 + 前缀截断；同章内按 order）+ 回显（targetType/targetId/atNodeId）、
// update 冲突（conflicts + 保持手动值）、compute 404 映射（OUTLINE_NODE_NOT_FOUND /
// ENTITY_NOT_FOUND，含 at_node 软删）
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createEntity, SCHEMA_VERSION, updateEntity, writeOutlineFile } from "@whispering233/ai-editor-db";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { errorHandler } from "../middleware/error.js";
import {
  closeProject,
  getCurrentProject,
  initProject,
  setCurrentProject,
} from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { deltaRoutes } from "./delta.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "delta-"));
  tmpDirs.push(dir);
  return dir;
}

/** 组装带中间件的测试 app（delta 路由） */
function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/delta", deltaRoutes);
  return app;
}

/** JSON 请求辅助（relation.test.ts createRel 同款简洁：path 由调用处 app.request 提供） */
function jsonRequest(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { ...HOST_HEADERS, "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
}

/** 标准大纲树：卷 vol-1 → 章 ch-1 → 场景 sc-1（compute 树路径测试用） */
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

/** 大纲树变体：sc-1 已软删（软删语义；路由前置校验应 404） */
function softDeletedSceneOutline(): OutlineFileTree {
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
            children: [
              {
                id: "sc-1",
                type: "scene",
                title: "场景一",
                updated_at: "2026-08-01T10:00:00Z",
                deleted: true,
                deleted_at: "2026-08-01T12:00:00Z",
              },
            ],
          },
        ],
      },
    ],
  };
}

/** 大纲树变体：ch-1 已软删（章节锚点可见性联动测试用：Delta 挂章 → 软删章 → 过滤） */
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
            children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: "2026-08-01T10:00:00Z" }],
          },
        ],
      },
    ],
  };
}

/** 大纲树变体：双章（ch-1/ch-2 同级，各带一场景）——章序前缀测试用（更早章参与累积、之后的章不参与） */
function twoChapterOutline(): OutlineFileTree {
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
          {
            id: "ch-2",
            type: "chapter",
            title: "第二章",
            updated_at: "2026-08-01T10:00:00Z",
            children: [{ id: "sc-2", type: "scene", title: "场景二", updated_at: "2026-08-01T10:00:00Z" }],
          },
        ],
      },
    ],
  };
}

/** open 项目 + 标准大纲树 + 角色实体（data 初始 combat_power=100、tags=["剑"]），返回 { app, charId } */
function seed(): { app: Hono; charId: string } {
  const dir = makeTmpDir();
  setCurrentProject(initProject(dir));
  writeOutlineFile(dir, standardOutline());
  const project = getCurrentProject()!;
  const char = createEntity(project.db, {
    type: "character",
    name: "阿强",
    data: { combat_power: 100, tags: ["剑"] },
  });
  return { app: buildApp(), charId: char.id };
}

/** POST /api/v1/delta 辅助（返回 { status, body }） */
async function postDelta(
  app: Hono,
  body: Record<string, unknown>,
): Promise<{ status: number; body: { success: boolean; data?: Record<string, unknown>; error?: { code: string; message?: string; fields?: string[] } } }> {
  const res = await app.request("/api/v1/delta", jsonRequest("POST", body));
  return { status: res.status, body: (await res.json()) as { success: boolean; data?: Record<string, unknown>; error?: { code: string; message?: string; fields?: string[] } } };
}

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-delta-"));
  setCurrentProject(null);
});

afterEach(() => {
  const cur = getCurrentProject();
  if (cur !== null) {
    closeProject(cur);
    setCurrentProject(null);
  }
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ============ POST /api/v1/delta ============

describe("POST /api/v1/delta 追加", () => {
  it("201 + ok 包裹 + applied 全字段（id 前缀 delta-、changes 原样、order 服务端生成）", async () => {
    const { app, charId } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "combat_power", op: "set", to: 150 }],
      description: "张三获得断剑认可",
    });
    expect(status).toBe(201);
    expect(body.success).toBe(true);
    expect(String(body.data?.id)).toMatch(/^delta-/);
    expect(body.data?.applied).toEqual({
      id: expect.stringMatching(/^delta-/),
      nodeId: "ch-1",
      targetType: "character",
      targetId: charId,
      changes: [{ field: "combat_power", op: "set", to: 150 }],
      description: "张三获得断剑认可",
      order: 1,
      createdAt: expect.any(String),
    });
  });

  it("两次 POST order 全局单调递增", async () => {
    const { app, charId } = await seed();
    const base = {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "d1",
    };
    const first = await postDelta(app, base);
    const second = await postDelta(app, { ...base, description: "d2" });
    expect((first.body.data?.applied as { order?: number } | undefined)?.order).toBe(1);
    expect((second.body.data?.applied as { order?: number } | undefined)?.order).toBe(2);
  });

  it("空 changes → 400 VALIDATION_ERROR（含 fields）", async () => {
    const { app, charId } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [],
      description: "x",
    });
    expect(status).toBe(400);
    expect(body.error?.code).toBe("VALIDATION_ERROR");
    expect(body.error?.fields).toContain("changes");
  });

  it("非法 op → 400 VALIDATION_ERROR（schema enum 拦截）", async () => {
    const { app, charId } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "replace", to: 1 }],
      description: "x",
    });
    expect(status).toBe(400);
    expect(body.error?.code).toBe("VALIDATION_ERROR");
  });

  it("per-op 必填：update 缺 from → 400；add 缺 value → 400", async () => {
    const { app, charId } = await seed();
    const updateMissingFrom = await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "combat_power", op: "update", to: 200 }],
      description: "x",
    });
    expect(updateMissingFrom.status).toBe(400);
    expect(updateMissingFrom.body.error?.code).toBe("VALIDATION_ERROR");
    expect(updateMissingFrom.body.error?.message).toContain("from");

    const addMissingValue = await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "tags", op: "add" }],
      description: "x",
    });
    expect(addMissingValue.status).toBe(400);
    expect(addMissingValue.body.error?.code).toBe("VALIDATION_ERROR");
    expect(addMissingValue.body.error?.message).toContain("value");
  });

  it("per-op 必填（表驱动补齐）：remove 缺 value → 400；set 缺 to → 400", async () => {
    const { app, charId } = await seed();
    const cases: Array<{ name: string; change: Record<string, unknown>; missing: string }> = [
      { name: "remove 缺 value", change: { field: "tags", op: "remove" }, missing: "value" },
      { name: "set 缺 to", change: { field: "combat_power", op: "set" }, missing: "to" },
    ];
    for (const c of cases) {
      const { status, body } = await postDelta(app, {
        node_id: "ch-1",
        target_type: "character",
        target_id: charId,
        changes: [c.change],
        description: "x",
      });
      expect(status).toBe(400);
      expect(body.error?.code).toBe("VALIDATION_ERROR");
      expect(body.error?.message).toContain(c.missing);
    }
  });

  it("node_id 不存在 → 404 OUTLINE_NODE_NOT_FOUND（防死记录）", async () => {
    const { app, charId } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "sc-999",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "x",
    });
    expect(status).toBe(404);
    expect(body.error?.code).toBe("OUTLINE_NODE_NOT_FOUND");
  });

  it("target_type=outline_node → 400 VALIDATION_ERROR（S13.3 收紧：变更目标仅实体类型）", async () => {
    const { app } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "ch-1",
      target_type: "outline_node",
      target_id: "sc-1",
      changes: [{ field: "status", op: "set", to: "active" }],
      description: "x",
    });
    expect(status).toBe(400);
    expect(body.error?.code).toBe("VALIDATION_ERROR");
    expect(body.error?.message).toContain("outline_node");
 // oracle 可选建议：锁定合法类型列表措辞，防未来列表变更与 漂移无感
    expect(body.error?.message).toContain("character/setting/location/hook");
  });

  it("target_type=event → 400 VALIDATION_ERROR（event 不产生 Delta，C2 收紧）", async () => {
    const { app, charId } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "ch-1",
      target_type: "event",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "x",
    });
    expect(status).toBe(400);
    expect(body.error?.code).toBe("VALIDATION_ERROR");
    expect(body.error?.message).toContain("event");
  });

  it("target_type 白名单先于节点存在性校验（outline_node + 不存在节点 → 400 而非 404）", async () => {
    const { app, charId } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "sc-999", // 不存在：若 target_type 校验在后，这里会先 404
      target_type: "outline_node",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "x",
    });
    expect(status).toBe(400);
    expect(body.error?.code).toBe("VALIDATION_ERROR");
  });

  it("target_type=未知类型 → 400 VALIDATION_ERROR；character → 201（白名单回归）", async () => {
    const { app, charId } = await seed();
    const unknown = await postDelta(app, {
      node_id: "ch-1",
      target_type: "weird_type",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "x",
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error?.code).toBe("VALIDATION_ERROR");
    expect(unknown.body.error?.message).toContain("weird_type");

    const character = await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "回归",
    });
    expect(character.status).toBe(201);
    expect(character.body.data?.applied).toMatchObject({ targetType: "character", targetId: charId });
  });

  it("node_id 指向非软删的**场景**节点 → 400 VALIDATION_ERROR（卡片 1.2：锚点仅章）", async () => {
    const { app, charId } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "sc-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "x",
    });
    expect(status).toBe(400);
    expect(body.error?.code).toBe("VALIDATION_ERROR");
    expect(body.error?.message).toContain("须为章");
  });

  it("node_id 指向**卷**节点 → 400 VALIDATION_ERROR（卡片 1.2：锚点仅章）", async () => {
    const { app, charId } = await seed();
    const { status, body } = await postDelta(app, {
      node_id: "vol-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "x",
    });
    expect(status).toBe(400);
    expect(body.error?.code).toBe("VALIDATION_ERROR");
    expect(body.error?.message).toContain("须为章");
  });

  it("node_id 指向软删节点 → 404 OUTLINE_NODE_NOT_FOUND（防死记录）", async () => {
    const { app, charId } = await seed();
 // 重写大纲树：sc-1 标 deleted（软删语义；存在性校验先于层级校验 → 404 而非 400）
    const project = getCurrentProject()!;
    writeOutlineFile(project.root, softDeletedSceneOutline());
    const { status, body } = await postDelta(app, {
      node_id: "sc-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "x",
    });
    expect(status).toBe(404);
    expect(body.error?.code).toBe("OUTLINE_NODE_NOT_FOUND");
  });
});

// ============ GET /api/v1/delta/node/:nodeId ============

describe("GET /api/v1/delta/node/:nodeId", () => {
  it("有 Delta → 200 列表含 targetName + 按 order 升序", async () => {
    const { app, charId } = await seed();
    await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "d1",
    });
    await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "b", op: "set", to: 2 }],
      description: "d2",
    });
    const res = await app.request("/api/v1/delta/node/ch-1", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; data: { nodeId: string; deltas: Array<Record<string, unknown>> } };
    expect(body.success).toBe(true);
    expect(body.data.nodeId).toBe("ch-1");
    expect(body.data.deltas).toHaveLength(2);
    expect(body.data.deltas[0]).toMatchObject({ description: "d1", order: 1, targetName: "阿强", targetId: charId });
    expect(body.data.deltas[1]).toMatchObject({ description: "d2", order: 2, targetName: "阿强", targetId: charId });
  });

  it("无 Delta 节点 → 200 空数组", async () => {
    const { app } = await seed();
    const res = await app.request("/api/v1/delta/node/ch-1", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()) as { data: unknown }).toEqual({ success: true, data: { nodeId: "ch-1", deltas: [] } });
  });

  it("节点不存在 → 200 空数组（非 404——未定义该端点 404）", async () => {
    const { app } = await seed();
    const res = await app.request("/api/v1/delta/node/sc-999", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()) as { data: unknown }).toEqual({ success: true, data: { nodeId: "sc-999", deltas: [] } });
  });

  it("触发节点已软删 → 200 空数组（可见性联动：先挂 Delta 再软删，记录被过滤）", async () => {
    const { app, charId } = await seed();
 // 先挂一条正常可见的 Delta（触发节点 ch-1 未删）
    await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "a", op: "set", to: 1 }],
      description: "d1",
    });
 // 软删触发节点（章）：其余」全部 Delta 视同不可见（listDeltasByNode 三态过滤）
    const project = getCurrentProject()!;
    writeOutlineFile(project.root, softDeletedChapterOutline());
    const res = await app.request("/api/v1/delta/node/ch-1", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()) as { data: unknown }).toEqual({ success: true, data: { nodeId: "ch-1", deltas: [] } });
  });
});

// ============ POST /api/v1/delta/compute ============

describe("POST /api/v1/delta/compute 状态计算", () => {
  it("章序前缀累积：章上的 Delta 在 at_node=其下场景时生效（同章内按 order 序）", async () => {
    const { app, charId } = await seed();
 // 章上的两条 Delta（卡片 1.2 后锚点仅章——场景/卷上的存量 Delta 不参与；
 // 跨章累积与截断见下一条用例）：
 // 第一条 set status=alive，第二条 set combat_power=150 + add tags
    await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "status", op: "set", to: "alive" }],
      description: "章内变更一",
    });
    await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [
        { field: "combat_power", op: "set", to: 150 },
        { field: "tags", op: "add", value: "断剑" },
      ],
      description: "章内变更二",
    });
    const res = await app.request(
      "/api/v1/delta/compute",
      jsonRequest("POST", { target_type: "character", target_id: charId, at_node_id: "sc-1" }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: {
        targetType: string;
        targetId: string;
        atNodeId: string;
        state: Record<string, unknown>;
        appliedDeltas: Array<{ nodeId: string; description: string; changes: unknown[]; skipped?: unknown[] }>;
        conflicts: unknown[];
      };
    };
    expect(body.success).toBe(true);
 // 回显断言（oracle 建议补齐）：targetType/targetId/atNodeId 原样回显
    expect(body.data.targetType).toBe("character");
    expect(body.data.targetId).toBe(charId);
    expect(body.data.atNodeId).toBe("sc-1");
    expect(body.data.state).toEqual({ combat_power: 150, tags: ["剑", "断剑"], status: "alive" });
    expect(body.data.appliedDeltas).toHaveLength(2);
    expect(body.data.appliedDeltas[0].nodeId).toBe("ch-1");
    expect(body.data.appliedDeltas[1].nodeId).toBe("ch-1");
 // 同章内按 order 升序（全局单调递增的服务端 order）
    expect(body.data.appliedDeltas[0].description).toBe("章内变更一");
    expect(body.data.appliedDeltas[1].description).toBe("章内变更二");
    expect(body.data.conflicts).toEqual([]);
  });

  it("章序前缀：更早章的 Delta 参与累积，之后的章不参与（10-data-model §4 章序前缀累积）", async () => {
    const { app, charId } = await seed();
 // 换成双章树（ch-1 / ch-2 同级），两章各挂一条 Delta（第二条 update 依赖第一条，证明按章序应用）
    const project = getCurrentProject()!;
    writeOutlineFile(project.root, twoChapterOutline());
    await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "combat_power", op: "set", to: 150 }],
      description: "第一章变更",
    });
    await postDelta(app, {
      node_id: "ch-2",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "combat_power", op: "update", from: 150, to: 200 }],
      description: "第二章变更",
    });
 // 查询点在 ch-2 下（sc-2）：章序前缀 = [ch-1, ch-2] → 两条都参与（跨章累积）
    const atCh2 = await app.request(
      "/api/v1/delta/compute",
      jsonRequest("POST", { target_type: "character", target_id: charId, at_node_id: "sc-2" }),
    );
    expect(atCh2.status).toBe(200);
    const body = (await atCh2.json()) as {
      data: {
        state: Record<string, unknown>;
        appliedDeltas: Array<{ nodeId: string }>;
        conflicts: unknown[];
      };
    };
    expect(body.data.state.combat_power).toBe(200);
    expect(body.data.appliedDeltas.map((d) => d.nodeId)).toEqual(["ch-1", "ch-2"]);
    expect(body.data.conflicts).toEqual([]);
 // 查询点在 ch-1 下（sc-1）：前缀 = [ch-1] → 第二章的 Delta 不参与（前缀截断）
    const atCh1 = await app.request(
      "/api/v1/delta/compute",
      jsonRequest("POST", { target_type: "character", target_id: charId, at_node_id: "sc-1" }),
    );
    expect(atCh1.status).toBe(200);
    const body1 = (await atCh1.json()) as {
      data: { state: Record<string, unknown>; appliedDeltas: Array<{ nodeId: string }> };
    };
    expect(body1.data.state.combat_power).toBe(150);
    expect(body1.data.appliedDeltas.map((d) => d.nodeId)).toEqual(["ch-1"]);
  });

  it("update 冲突：手动改值后 from 断裂 → conflicts 非空 + state 保持手动值", async () => {
    const { app, charId } = await seed();
 // 手动编辑 data（不产生 Delta，属正常用户行为）：combat_power 100 → 250
    const project = getCurrentProject()!;
    updateEntity(project.db, charId, { data: { combat_power: 250 } });
 // 挂 update Delta（from=100 已与当前值断裂）
    await postDelta(app, {
      node_id: "ch-1",
      target_type: "character",
      target_id: charId,
      changes: [{ field: "combat_power", op: "update", from: 100, to: 200 }],
      description: "过时变更",
    });
    const res = await app.request(
      "/api/v1/delta/compute",
      jsonRequest("POST", { target_type: "character", target_id: charId, at_node_id: "sc-1" }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        state: Record<string, unknown>;
        appliedDeltas: Array<{ skipped?: Array<Record<string, unknown>> }>;
        conflicts: Array<Record<string, unknown>>;
      };
    };
    expect(body.data.state).toEqual({ combat_power: 250, tags: ["剑"] }); // 手动值保持，update 被跳过
    expect(body.data.conflicts).toHaveLength(1);
    expect(body.data.conflicts[0]).toMatchObject({
      deltaId: expect.stringMatching(/^delta-/),
      field: "combat_power",
      expected: 100,
      actual: 250,
    });
    expect(body.data.appliedDeltas[0].skipped).toEqual([{ index: 0, field: "combat_power", expected: 100, actual: 250 }]);
  });

  it("at_node_id 不存在 → 404 OUTLINE_NODE_NOT_FOUND", async () => {
    const { app, charId } = await seed();
    const res = await app.request(
      "/api/v1/delta/compute",
      jsonRequest("POST", { target_type: "character", target_id: charId, at_node_id: "sc-999" }),
    );
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("OUTLINE_NODE_NOT_FOUND");
  });

  it("at_node_id 指向软删节点 → 404 OUTLINE_NODE_NOT_FOUND（路由层前置校验）", async () => {
    const { app, charId } = await seed();
 // 重写大纲树：sc-1 标 deleted（软删语义；assertOutlineNode 同 POST 前置校验）
    const project = getCurrentProject()!;
    writeOutlineFile(project.root, softDeletedSceneOutline());
    const res = await app.request(
      "/api/v1/delta/compute",
      jsonRequest("POST", { target_type: "character", target_id: charId, at_node_id: "sc-1" }),
    );
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("OUTLINE_NODE_NOT_FOUND");
  });

  it("目标实体不存在 → 404 ENTITY_NOT_FOUND", async () => {
    const { app } = await seed();
    const res = await app.request(
      "/api/v1/delta/compute",
      jsonRequest("POST", { target_type: "character", target_id: "char-999", at_node_id: "sc-1" }),
    );
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("ENTITY_NOT_FOUND");
  });
});
