import { describe, expect, it } from "vitest";
import type { Hono } from "hono";
import { createRelation, createOutlineNode, deleteOutlineNode, findOutlineNode, readOutlineFile } from "@whispering233/ai-editor-db";
import { getCurrentProject } from "../project-context.js";
import { api, apiRequest, createTestApp, createTestBook, HOST_HEADERS, projectCycle } from "../test-support/index.js";
import { entityRoutes } from "./entity.js";
import { trashRoutes } from "./trash.js";

const T0 = "2026-08-01T10:00:00Z";

const cycle = projectCycle();
const app = createTestApp([
  { path: "/api/v1/entity", routes: entityRoutes },
  { path: "/api/v1/trash", routes: trashRoutes },
]);

async function createCharacter(app: Hono, name: string): Promise<{ id: string }> {
  const res = await api(app).post("/api/v1/entity/character", { name });
  expect(res.status).toBe(201);
  return (res).data as { id: string };
}

function seedDelta(entityId: string): void {
  getCurrentProject()!.db
    .prepare(
      'INSERT INTO delta_records (id, node_id, target_type, target_id, changes, description, "order", created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(`delta-${entityId}`, "sc-1", "character", entityId, "[]", "测试", 1, T0, T0);
}

function seedRelation(sourceId: string, targetId: string): void {
  const project = getCurrentProject()!;
  createRelation(
    project.db,
    { sourceType: "character", sourceId, targetType: "character", targetId, relationType: "ally" },
    project.root,
  );
}

describe("GET /api/v1/trash 列表（entities 填充）", () => {
  it("entities 含软删实体（deletedAt camelCase 透传），nodes 为空", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三");
    await createCharacter(app, "李四");
    await app.request(`/api/v1/entity/character/${id}`, { method: "DELETE", headers: HOST_HEADERS });

    const body = await api(app).get<{ entities: Array<Record<string, unknown>>; nodes: unknown[] }>("/api/v1/trash");
    expect(body.status).toBe(200);
    expect(body.data.entities).toHaveLength(1);
    expect(body.data.entities[0]).toEqual({ id, type: "character", name: "张三", deletedAt: expect.any(String) });
    expect(body.data.nodes).toEqual([]);
  });

  it("空回收站 → entities 与 nodes 均空数组", async () => {
    cycle.open(createTestBook());
    await createCharacter(app, "张三");
    const res = await app.request("/api/v1/trash", { headers: HOST_HEADERS });
    expect(await res.json()).toEqual({ success: true, data: { entities: [], nodes: [] } });
  });
});

describe("POST /api/v1/trash/entity/:type/:id/restore", () => {
  it("级联还原关系+Delta 计数正确；实体与级联行恢复可见（常规查询/详情）", async () => {
    cycle.open(createTestBook());
    const { id: a } = await createCharacter(app, "张三");
    const { id: b } = await createCharacter(app, "李四");
    seedRelation(a, b);
    seedDelta(a);
    await app.request(`/api/v1/entity/character/${a}`, { method: "DELETE", headers: HOST_HEADERS });
    expect((await app.request(`/api/v1/entity/character/${a}`, { headers: HOST_HEADERS })).status).toBe(404);
    const trash = await api(app).get("/api/v1/trash");
    expect(((trash) as { data: { entities: unknown[] } }).data.entities).toHaveLength(1);

    const res = await app.request(`/api/v1/trash/entity/character/${a}/restore`, apiRequest("POST"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { restored: true, restoredRelations: 1, restoredDeltas: 1 },
    });
    const detailBody = await api(app).get<{ relations: unknown[]; deltaCount: number }>(`/api/v1/entity/character/${a}`);
    expect(detailBody.status).toBe(200);
    expect(detailBody.data.relations).toHaveLength(1);
    expect(detailBody.data.deltaCount).toBe(1);
    const after = await api(app).get("/api/v1/trash");
    expect(((after) as { data: { entities: unknown[] } }).data.entities).toEqual([]);
  });

  it("未软删实体/不存在 → 404 ENTITY_NOT_FOUND；非法 type → 400 VALIDATION_ERROR", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三");
    const live = await api(app).post(`/api/v1/trash/entity/character/${id}/restore`);
    expect(live.status).toBe(404);
    expect(((live) as { error: { code: string } }).error.code).toBe("ENTITY_NOT_FOUND");
    const missing = await api(app).post(`/api/v1/trash/entity/character/char-999/restore`);
    expect(missing.status).toBe(404);
    const badType = await api(app).post(`/api/v1/trash/entity/dragon/char-1/restore`);
    expect(badType.status).toBe(400);
    expect(((badType) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
  });
});

describe("DELETE /api/v1/trash/entity/:type/:id（purge）", () => {
  it("未软删实体 → 400 VALIDATION_ERROR（purge 仅用于回收站清理），实体不受影响", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三");
    const res = await api(app).delete(`/api/v1/trash/entity/character/${id}`);
    expect(res.status).toBe(400);
    expect(((res) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    expect((await app.request(`/api/v1/entity/character/${id}`, { headers: HOST_HEADERS })).status).toBe(200);
  });

  it("purge：本体+关系+Delta 物理清除；残留 restore/purge 请求 → 404", async () => {
    cycle.open(createTestBook());
    const { id: a } = await createCharacter(app, "张三");
    const { id: b } = await createCharacter(app, "李四");
    seedRelation(a, b);
    seedDelta(a);
    await app.request(`/api/v1/entity/character/${a}`, { method: "DELETE", headers: HOST_HEADERS });

    const res = await app.request(`/api/v1/trash/entity/character/${a}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { purged: true } });
    expect((await app.request(`/api/v1/entity/character/${a}`, { headers: HOST_HEADERS })).status).toBe(404);
    const bDetail = await api(app).get(`/api/v1/entity/character/${b}`);
    expect(((bDetail) as { data: { relations: unknown[] } }).data.relations).toEqual([]);
    const trash = await api(app).get("/api/v1/trash");
    expect(((trash) as { data: { entities: unknown[] } }).data.entities).toEqual([]);
    const staleRestore = await api(app).post(`/api/v1/trash/entity/character/${a}/restore`);
    expect(staleRestore.status).toBe(404);
    expect(((staleRestore) as { error: { code: string } }).error.code).toBe("ENTITY_NOT_FOUND");
    const stalePurge = await api(app).delete(`/api/v1/trash/entity/character/${a}`);
    expect(stalePurge.status).toBe(404);
  });
});

describe("POST /api/v1/trash/clear（全部清空）", () => {
  it("空回收站 → 200 { purgedEntities: 0, purgedNodes: 0 }（幂等，不 400/404）", async () => {
    cycle.open(createTestBook());
    await createCharacter(app, "张三");

    const res = await app.request("/api/v1/trash/clear", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { purgedEntities: 0, purgedNodes: 0 } });
  });

  it("软删卷挂 2 软删章 + 1 软删实体 → 计数含子树，outline.json 整棵消失，未软删对象不动", async () => {
    cycle.open(createTestBook());
    const project = getCurrentProject()!;

    const volume = createOutlineNode(project.root, { type: "volume", title: "软删卷", parentId: "root", updatedAt: T0 });
    createOutlineNode(project.root, { type: "chapter", title: "章一", parentId: volume.id, updatedAt: T0 });
    createOutlineNode(project.root, { type: "chapter", title: "章二", parentId: volume.id, updatedAt: T0 });
    const liveVolume = createOutlineNode(project.root, { type: "volume", title: "在册卷", parentId: "root", updatedAt: T0 });
    const liveChapter = createOutlineNode(project.root, { type: "chapter", title: "在册章", parentId: liveVolume.id, updatedAt: T0 });
    deleteOutlineNode(project.root, volume.id, T0);

    const { id: deletedId } = await createCharacter(app, "张三");
    const { id: liveId } = await createCharacter(app, "李四");
    await app.request(`/api/v1/entity/character/${deletedId}`, { method: "DELETE", headers: HOST_HEADERS });

    const res = await app.request("/api/v1/trash/clear", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { purgedEntities: 1, purgedNodes: 3 } });

    const tree = readOutlineFile(project.root);
    expect(tree.children.map((n) => n.id)).toEqual([liveVolume.id]);
    expect(findOutlineNode(tree, liveChapter.id)).toBeDefined();
    expect(findOutlineNode(tree, volume.id)).toBeUndefined();

    expect((await app.request(`/api/v1/entity/character/${deletedId}`, { headers: HOST_HEADERS })).status).toBe(404);
    expect((await app.request(`/api/v1/entity/character/${liveId}`, { headers: HOST_HEADERS })).status).toBe(200);

    const trash = await api(app).get("/api/v1/trash");
    expect(((trash) as { data: unknown }).data).toEqual({ entities: [], nodes: [] });
  });
});
