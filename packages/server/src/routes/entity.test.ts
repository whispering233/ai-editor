import { describe, expect, it } from "vitest";
import type { Hono } from "hono";
import { createEntity, createRelation, softDeleteEntity, upsertDocument } from "@whispering233/ai-editor-db";
import { getCurrentProject } from "../project-context.js";
import { apiRequest, createTestApp, createTestBook, HOST_HEADERS, projectCycle } from "../test-support/index.js";
import { expectHttpError, type HttpErrorCase } from "../test-support/http-error-table.js";
import { entityRoutes } from "./entity.js";
import { outlineRoutes } from "./outline.js";
import { relationRoutes } from "./relation.js";
import { trashRoutes } from "./trash.js";

const cycle = projectCycle();
const app = createTestApp([
  { path: "/api/v1/entity", routes: entityRoutes },
  { path: "/api/v1/outline", routes: outlineRoutes },
  { path: "/api/v1/relation", routes: relationRoutes },
  { path: "/api/v1/trash", routes: trashRoutes },
]);

async function createCharacter(app: Hono, name: string, data?: Record<string, unknown>): Promise<{ id: string }> {
  const res = await app.request(`/api/v1/entity/character`, apiRequest("POST", { name, ...(data ? { data } : {}) }));
  expect(res.status).toBe(201);
  return (await res.json()).data as { id: string };
}

describe("GET /api/v1/entity/:type 列表", () => {
  it("空列表 → items 空 + total 0 + 分页缺省", async () => {
    cycle.open(createTestBook());
    const res = await app.request("/api/v1/entity/character", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { items: [], total: 0, offset: 0, limit: 50 } });
  });

  it("列表返回 EntitySummary（camelCase + 摘要字段）", async () => {
    cycle.open(createTestBook());
    await createCharacter(app, "张三", { role: "主角", status: "alive", custom_fields: { x: 1 } });
    const res = await app.request("/api/v1/entity/character", { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { items: Array<Record<string, unknown>>; total: number } };
    expect(body.data.total).toBe(1);
    const item = body.data.items[0];
    expect(item).toMatchObject({ type: "character", name: "张三", createdAt: expect.any(String), updatedAt: expect.any(String) });
    expect((item.summary as Record<string, unknown>).role).toBe("主角");
    expect((item.summary as Record<string, unknown>).status).toBeUndefined();
  });

  it("type 过滤：不同 type 互不串扰", async () => {
    cycle.open(createTestBook());
    await createCharacter(app, "张三");
    await app.request("/api/v1/entity/setting", apiRequest("POST", { name: "修仙世界" }));
    const res = await app.request("/api/v1/entity/setting", { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { items: Array<{ name: string }>; total: number } };
    expect(body.data.total).toBe(1);
    expect(body.data.items[0].name).toBe("修仙世界");
  });

  it.each([
    { name: "非法 type → 400 VALIDATION_ERROR", method: "GET", path: "/api/v1/entity/dragon", body: undefined, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    cycle.open(createTestBook());
    await expectHttpError(app, row);
  });

  it("q 模糊搜索 + limit 分页", async () => {
    cycle.open(createTestBook());
    await createCharacter(app, "张三");
    await createCharacter(app, "李四");
    const q = await app.request("/api/v1/entity/character?q=张三", { headers: HOST_HEADERS });
    const qBody = (await q.json()) as { data: { items: Array<{ name: string }>; total: number } };
    expect(qBody.data.total).toBe(1);
    expect(qBody.data.items[0].name).toBe("张三");
    const limited = await app.request("/api/v1/entity/character?limit=1", { headers: HOST_HEADERS });
    const lBody = (await limited.json()) as { data: { items: unknown[]; total: number; limit: number } };
    expect(lBody.data.items).toHaveLength(1);
    expect(lBody.data.total).toBe(2);
    expect(lBody.data.limit).toBe(1);
  });

  it("sort=priority：档位升序（主角 → 龙套）+ 未分级沉底（服务端透传 data.priority）；未知档位仍 400", async () => {
    cycle.open(createTestBook());
    await createCharacter(app, "甲无档");
    await createCharacter(app, "乙主角", { priority: "protagonist" });
    await createCharacter(app, "丙龙套", { priority: "extra" });
    const res = await app.request("/api/v1/entity/character?sort=priority", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { items: Array<{ name: string }>; total: number } };
    expect(body.data.total).toBe(3);
    expect(body.data.items.map((i) => i.name)).toEqual(["乙主角", "丙龙套", "甲无档"]);
    const bad = await app.request("/api/v1/entity/character?sort=relevance", { headers: HOST_HEADERS });
    expect(bad.status).toBe(400);
  });

  it("sort=priority：data 非法 JSON 的坏行不打挂整表（json_valid 守卫 → 200，非 500）", async () => {
    cycle.open(createTestBook());
    await createCharacter(app, "乙主角", { priority: "protagonist" });
    getCurrentProject()!
      .db.prepare("INSERT INTO entities (id, type, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run("char-bad", "character", "坏行", "{", "2026-09-01T00:00:00Z", "2026-09-01T00:00:00Z");
    const res = await app.request("/api/v1/entity/character?sort=priority", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { items: Array<{ name: string }>; total: number } };
    expect(body.data.total).toBe(2);
    expect(body.data.items.map((i) => i.name)).toEqual(["乙主角", "坏行"]);
  });

  it("priority 清空语义：PUT data.priority = null 回到「未分级」；空串 400（枚举字段例外）", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "清档角色", { priority: "protagonist" });
    const cleared = await app.request(`/api/v1/entity/character/${id}`, apiRequest("PUT", { data: { priority: null } }));
    expect(cleared.status).toBe(200);
    const detail = await app.request(`/api/v1/entity/character/${id}`, { headers: HOST_HEADERS });
    const body = (await detail.json()) as { data: { data: Record<string, unknown> } };
    expect(body.data.data.priority).toBeNull();
    const bad = await app.request(`/api/v1/entity/character/${id}`, apiRequest("PUT", { data: { priority: "" } }));
    expect(bad.status).toBe(400);
  });

  it("软删对象默认过滤", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "将删");
    await app.request(`/api/v1/entity/character/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    const res = await app.request("/api/v1/entity/character", { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { items: unknown[]; total: number } };
    expect(body.data.total).toBe(0);
  });

  it("标签筛选 tag（K2）：统一 data.tags 包含匹配（setting 与 event 同语义）；无匹配 → 空", async () => {
    cycle.open(createTestBook());
    await app.request("/api/v1/entity/setting", apiRequest("POST", { name: "青云门", data: { tags: ["势力", "宗门"] } }));
    await app.request("/api/v1/entity/setting", apiRequest("POST", { name: "藏剑阁", data: { tags: ["势力"] } }));
    await app.request("/api/v1/entity/setting", apiRequest("POST", { name: "天地法则", data: { tags: ["法则"] } }));
    const hit = await app.request("/api/v1/entity/setting?tag=宗门", { headers: HOST_HEADERS });
    const hitBody = (await hit.json()) as { data: { items: Array<{ name: string }>; total: number } };
    expect(hitBody.data.total).toBe(1);
    expect(hitBody.data.items[0].name).toBe("青云门");
    const multi = await app.request("/api/v1/entity/setting?tag=势力", { headers: HOST_HEADERS });
    const multiBody = (await multi.json()) as { data: { total: number } };
    expect(multiBody.data.total).toBe(2);
    const none = await app.request("/api/v1/entity/setting?tag=不存在", { headers: HOST_HEADERS });
    expect(((await none.json()) as { data: { total: number } }).data.total).toBe(0);
    await createCharacter(app, "张三");
    const charNone = await app.request("/api/v1/entity/character?tag=势力", { headers: HOST_HEADERS });
    expect(((await charNone.json()) as { data: { total: number } }).data.total).toBe(0);
    const all = await app.request("/api/v1/entity/setting", { headers: HOST_HEADERS });
    const allBody = (await all.json()) as { data: { items: Array<{ summary: Record<string, unknown> }> } };
    const qingyun = allBody.data.items.find((i) => (i.summary.tags as string[]).includes("宗门"))!;
    expect(qingyun.summary.tags).toEqual(["势力", "宗门"]);
  });

  it("M2：setting 列表附加上级设定（parentId/parentName，belongs_to 映射）与描述摘要（截断 100 字符）", async () => {
    cycle.open(createTestBook());
    const parentRes = await app.request("/api/v1/entity/setting", apiRequest("POST", { name: "修真界", data: { description: "修仙世界总纲，包含灵气、境界、宗门三大体系。" } }));
    const parentId = ((await parentRes.json()) as { data: { id: string } }).data.id;
    const childRes = await app.request("/api/v1/entity/setting", apiRequest("POST", { name: "青云门", data: { description: "青云门是修真界第一宗门。" } }));
    const childId = ((await childRes.json()) as { data: { id: string } }).data.id;
    const project = getCurrentProject()!;
    createRelation(
      project.db,
      { sourceType: "setting", sourceId: childId, targetType: "setting", targetId: parentId, relationType: "belongs_to" },
      project.root,
    );
    const res = await app.request("/api/v1/entity/setting", { headers: HOST_HEADERS });
    const body = (await res.json()) as {
      data: {
        items: Array<{
          id: string;
          name: string;
          parentId?: string;
          parentName?: string;
          summary: Record<string, unknown>;
        }>;
      };
    };
    const childItem = body.data.items.find((i) => i.id === childId)!;
    expect(childItem.parentId).toBe(parentId);
    expect(childItem.parentName).toBe("修真界");
    expect(childItem.summary.description).toBe("青云门是修真界第一宗门。");
    const parentItem = body.data.items.find((i) => i.id === parentId)!;
    expect(parentItem.parentId).toBeUndefined();
    expect(parentItem.parentName).toBeUndefined();
    await app.request("/api/v1/entity/setting", apiRequest("POST", { name: "藏剑阁", data: { description: "玄".repeat(150) } }));
    const res2 = await app.request("/api/v1/entity/setting", { headers: HOST_HEADERS });
    const body2 = (await res2.json()) as {
      data: { items: Array<{ name: string; summary: Record<string, unknown> }> };
    };
    const longItem = body2.data.items.find((i) => i.name === "藏剑阁")!;
    expect(longItem.summary.description).toBe("玄".repeat(100));
    await createCharacter(app, "张三");
    const charRes = await app.request("/api/v1/entity/character", { headers: HOST_HEADERS });
    const charBody = (await charRes.json()) as { data: { items: Array<{ parentId?: string }> } };
    expect(charBody.data.items[0].parentId).toBeUndefined();
  });

  it("N1：parent_id 上级设定筛选——递归子树（含所有后代、不含自身）、不存在空结果、与 tag 组合、软删联动、分页正确、非 setting 忽略", async () => {
    cycle.open(createTestBook());
    const createSetting = async (name: string, tags?: string[]) => {
      const res = await app.request("/api/v1/entity/setting", apiRequest("POST", { name, data: tags !== undefined ? { tags } : {} }));
      return ((await res.json()) as { data: { id: string } }).data.id;
    };
    const worldId = await createSetting("世界", ["法则", "范围"]);
    const continentId = await createSetting("大陆", ["范围"]);
    const sectId = await createSetting("门派", ["势力"]);
    await createSetting("天地法则", ["法则"]);
    const project = getCurrentProject()!;
    const link = (childId: string, parentId: string) =>
      createRelation(
        project.db,
        { sourceType: "setting", sourceId: childId, targetType: "setting", targetId: parentId, relationType: "belongs_to" },
        project.root,
      );
    link(continentId, worldId);
    link(sectId, continentId);

    const list = async (url: string) => {
      const res = await app.request(url, { headers: HOST_HEADERS });
      const body = (await res.json()) as { data: { items: Array<{ id: string; name: string }>; total: number } };
      return body.data;
    };

    const all = await list(`/api/v1/entity/setting?parent_id=${worldId}`);
    expect(all.total).toBe(2);
    expect(new Set(all.items.map((i) => i.id))).toEqual(new Set([continentId, sectId]));
    const one = await list(`/api/v1/entity/setting?parent_id=${continentId}`);
    expect(one.total).toBe(1);
    expect(one.items[0].id).toBe(sectId);
    const leaf = await list(`/api/v1/entity/setting?parent_id=${sectId}`);
    expect(leaf.total).toBe(0);
    expect(leaf.items).toEqual([]);
    const ghost = await list("/api/v1/entity/setting?parent_id=set-ghost");
    expect(ghost.total).toBe(0);
    const combo = await list(`/api/v1/entity/setting?parent_id=${worldId}&tag=范围`);
    expect(combo.total).toBe(1);
    expect(combo.items[0].id).toBe(continentId);
    const page1 = await list(`/api/v1/entity/setting?parent_id=${worldId}&limit=1&offset=0`);
    expect(page1.total).toBe(2);
    expect(page1.items).toHaveLength(1);
    const page2 = await list(`/api/v1/entity/setting?parent_id=${worldId}&limit=1&offset=1`);
    expect(page2.total).toBe(2);
    expect(page2.items).toHaveLength(1);
    const del = await app.request(`/api/v1/entity/setting/${sectId}`, apiRequest("DELETE"));
    expect(del.status).toBe(200);
    const after = await list(`/api/v1/entity/setting?parent_id=${continentId}`);
    expect(after.total).toBe(0);
    await createCharacter(app, "张三");
    const charAll = await list(`/api/v1/entity/character?parent_id=${worldId}`);
    expect(charAll.total).toBe(1);
  });

  it("url 来源筛选（来源判重）：仅 reference 生效——归一后命中 / 未命中 / 空串不过滤；非 reference 传 url 被忽略且不报错", async () => {
    cycle.open(createTestBook());
    const createReference = async (name: string, data?: Record<string, unknown>) => {
      const res = await app.request("/api/v1/entity/reference", apiRequest("POST", { name, data: { type: "material", ...data } }));
      expect(res.status).toBe(201);
      return ((await res.json()) as { data: { id: string } }).data.id;
    };
    const plainId = await createReference("来源甲", { url: "https://example.com/a" });
    const slashedId = await createReference("来源乙", { url: " https://example.com/a/#frag " });
    await createReference("无来源");
    await createCharacter(app, "张三");

    const get = async (path: string) => {
      const res = await app.request(path, { headers: HOST_HEADERS });
      expect(res.status).toBe(200);
      return (await res.json()) as {
        success: boolean;
        data: { items: Array<{ id: string; summary: Record<string, unknown> }>; total: number; offset: number; limit: number };
      };
    };
    const q = encodeURIComponent("https://example.com/a");

    const hit = await get(`/api/v1/entity/reference?url=${q}`);
    expect(hit.success).toBe(true);
    expect(hit.data.total).toBe(2);
    expect(hit.data.offset).toBe(0);
    expect(hit.data.limit).toBe(50);
    expect(new Set(hit.data.items.map((i) => i.id))).toEqual(new Set([plainId, slashedId]));
    expect(hit.data.items.find((i) => i.id === slashedId)!.summary.url).toBe(" https://example.com/a/#frag ");

    const none = await get(`/api/v1/entity/reference?url=${encodeURIComponent("https://example.com/zzz")}`);
    expect(none.data.total).toBe(0);
    expect(none.data.items).toEqual([]);

    const blank = await get("/api/v1/entity/reference?url=");
    expect(blank.data.total).toBe(3);

    const charRes = await get(`/api/v1/entity/character?url=${q}`);
    expect(charRes.data.total).toBe(1);
  });
});

describe("GET /api/v1/entity/:type/:id 详情", () => {
  it("返回 data 完整 + deltaCount + relations 空（无关系时）", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三", { role: "主角" });
    const res = await app.request(`/api/v1/entity/character/${id}`, { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(body.data).toMatchObject({ id, type: "character", name: "张三", deltaCount: 0 });
    expect((body.data.data as Record<string, unknown>).role).toBe("主角");
    expect(body.data.relations).toEqual([]);
  });

  it("relations 紧邻：建立关系后详情返回（camelCase + name 填充）", async () => {
    cycle.open(createTestBook());
    const { id: a } = await createCharacter(app, "张三");
    const { id: b } = await createCharacter(app, "李四");
    const project = getCurrentProject()!;
    createRelation(
      project.db,
      { sourceType: "character", sourceId: a, targetType: "character", targetId: b, relationType: "ally" },
      project.root,
    );
    const res = await app.request(`/api/v1/entity/character/${a}`, { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { relations: Array<Record<string, unknown>> } };
    expect(body.data.relations).toHaveLength(1);
    expect(body.data.relations[0]).toMatchObject({
      sourceId: a,
      targetId: b,
      relationType: "ally",
      targetName: "李四",
      createdAt: expect.any(String),
    });
  });

  it("relations 双向邻接：A→B 关系在 B 的详情同样可见（target 方向，sourceName 填充）", async () => {
    cycle.open(createTestBook());
    const { id: a } = await createCharacter(app, "张三");
    const { id: b } = await createCharacter(app, "李四");
    const project = getCurrentProject()!;
    createRelation(
      project.db,
      { sourceType: "character", sourceId: a, targetType: "character", targetId: b, relationType: "ally" },
      project.root,
    );
    const res = await app.request(`/api/v1/entity/character/${b}`, { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { relations: Array<Record<string, unknown>> } };
    expect(body.data.relations).toHaveLength(1);
    expect(body.data.relations[0]).toMatchObject({
      sourceId: a,
      targetId: b,
      relationType: "ally",
      sourceName: "张三",
    });
  });

  it("relations 双向去重：自环 A→A 只出现一次", async () => {
    cycle.open(createTestBook());
    const { id: a } = await createCharacter(app, "张三");
    const project = getCurrentProject()!;
    createRelation(
      project.db,
      { sourceType: "character", sourceId: a, targetType: "character", targetId: a, relationType: "ally" },
      project.root,
    );
    const res = await app.request(`/api/v1/entity/character/${a}`, { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { relations: unknown[] } };
    expect(body.data.relations).toHaveLength(1);
  });

  it.each([
    { name: "不存在 → 404 ENTITY_NOT_FOUND", method: "GET", path: "/api/v1/entity/character/char-nope", body: undefined, status: 404, code: "ENTITY_NOT_FOUND", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    cycle.open(createTestBook());
    await expectHttpError(app, row);
  });

  it("已软删实体 → 404（常规查询过滤）", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三");
    await app.request(`/api/v1/entity/character/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    const res = await app.request(`/api/v1/entity/character/${id}`, { headers: HOST_HEADERS });
    expect(res.status).toBe(404);
  });
});

describe("POST /api/v1/entity/:type 创建", () => {
  it("201 + id 前缀 + createdAt；data 原样透传", async () => {
    cycle.open(createTestBook());
    const res = await app.request("/api/v1/entity/character", apiRequest("POST", { name: "张三", data: { role: "主角" } }));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { success: boolean; data: Record<string, unknown> };
    expect(body.success).toBe(true);
    expect(String(body.data.id)).toMatch(/^char-/);
    expect(body.data.createdAt).toEqual(expect.any(String));
    expect((body.data.data as Record<string, unknown>).role).toBe("主角");
  });

  it.each([
    { name: "name 缺失 → 400 VALIDATION_ERROR（含 fields）", method: "POST", path: "/api/v1/entity/character", body: { data: {} }, status: 400, code: "VALIDATION_ERROR", message: null, fields: ["name"] },
    { name: "name 超 100 字符 → 400", method: "POST", path: "/api/v1/entity/character", body: { name: "a".repeat(101) }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    cycle.open(createTestBook());
    await expectHttpError(app, row);
  });

  it("data 按类型精确校验：hook 非法 status → 400；合法通过", async () => {
    cycle.open(createTestBook());
    const bad = await app.request("/api/v1/entity/hook", apiRequest("POST", { name: "伏笔", data: { status: "sprouted" } }));
    expect(bad.status).toBe(400);
    const ok = await app.request("/api/v1/entity/hook", apiRequest("POST", { name: "伏笔", data: { status: "planted", payoff_timing: "slow_burn" } }));
    expect(ok.status).toBe(201);
  });
});

describe("PUT /api/v1/entity/:type/:id 部分更新", () => {
  it("更新 name；data 浅合并（未传字段保留）", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三", { role: "主角", status: "alive" });
    const res = await app.request(`/api/v1/entity/character/${id}`, apiRequest("PUT", { name: "张三丰", data: { role: "宗师" } }));
    expect(res.status).toBe(200);
    expect((await res.json()) as { data: { updated: boolean } }).toMatchObject({ data: { updated: true } });
    const detail = await app.request(`/api/v1/entity/character/${id}`, { headers: HOST_HEADERS });
    const body = (await detail.json()) as { data: { name: string; data: Record<string, unknown> } };
    expect(body.data.name).toBe("张三丰");
    expect(body.data.data).toEqual({ role: "宗师", status: "alive" });
  });

  it("空 body 的 PUT（部分更新无字段）→ 200 无变化", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三");
    const res = await app.request(`/api/v1/entity/character/${id}`, apiRequest("PUT", {}));
    expect(res.status).toBe(200);
  });

  it.each([
    { name: "不存在 → 404 ENTITY_NOT_FOUND", method: "PUT", path: "/api/v1/entity/character/char-nope", body: { name: "x" }, status: 404, code: "ENTITY_NOT_FOUND", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    cycle.open(createTestBook());
    await expectHttpError(app, row);
  });
});

describe("DELETE /api/v1/entity/:type/:id 软删", () => {
  it("删除成功 → cascaded 计数（0 关系 0 delta）", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三");
    const res = await app.request(`/api/v1/entity/character/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { deleted: true, cascaded: { relations: 0, deltas: 0 } },
    });
  });

  it("不存在 → 404；重复删除（已软删）→ 404（幂等语义：无副作用）", async () => {
    cycle.open(createTestBook());
    const { id } = await createCharacter(app, "张三");
    await app.request(`/api/v1/entity/character/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    const again = await app.request(`/api/v1/entity/character/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(again.status).toBe(404);
  });
});

const REF_BLOCKS = [
  { id: "r1", type: "heading", props: { level: 2 }, content: [{ type: "text", text: "五行摘抄" }] },
  { id: "r2", type: "paragraph", content: [{ type: "text", text: "木曰曲直" }] },
];
const REF_BLOCKS_JSON = JSON.stringify(REF_BLOCKS);
const REF_PLAIN_MD = "## 五行摘抄\n\n木曰曲直";

describe("reference 参考资料（正文进 document_records）", () => {
  async function createRef(app: Hono, body: Record<string, unknown>) {
    const res = await app.request("/api/v1/entity/reference", apiRequest("POST", body));
    return {
      status: res.status,
      json: (await res.json()) as { data: { id: string; data: Record<string, unknown> } },
    };
  }

  function entityData(id: string): Record<string, unknown> {
    const row = getCurrentProject()!.db.prepare("SELECT data FROM entities WHERE id = ?").get(id) as
      | { data: string }
      | undefined;
    return row === undefined ? {} : (JSON.parse(row.data) as Record<string, unknown>);
  }

  function refDocRow(ownerId: string) {
    return getCurrentProject()!.db
      .prepare(
        "SELECT content, content_text, created_at, updated_at FROM document_records WHERE owner_kind = 'reference' AND owner_id = ?",
      )
      .get(ownerId) as { content: string; content_text: string; created_at: string; updated_at: string } | undefined;
  }

  async function detailData(app: Hono, id: string): Promise<Record<string, unknown>> {
    const res = await app.request(`/api/v1/entity/reference/${id}`, { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    return ((await res.json()) as { data: { data: Record<string, unknown> } }).data.data;
  }

  it("创建带 content：entities.data 无 content、文档行有且投影正确（直查 SQLite）", async () => {
    cycle.open(createTestBook());
    const { status, json } = await createRef(app, {
      name: "五行摘抄",
      data: { type: "摘抄", tags: ["五行"], url: "https://example.com/a", content: REF_BLOCKS_JSON },
    });
    expect(status).toBe(201);
    const id = json.data.id;
    expect(id).toMatch(/^ref-/);
    expect(json.data.data.content).toBe(REF_BLOCKS_JSON);

    expect(entityData(id)).toEqual({ type: "摘抄", tags: ["五行"], url: "https://example.com/a" });
    expect("content" in entityData(id)).toBe(false);
    const row = refDocRow(id)!;
    expect(row.content).toBe(REF_BLOCKS_JSON);
    expect(row.content_text).toBe(REF_PLAIN_MD);
  });

  it("创建不带 content：不落文档行（先建条目后写正文）；url 不再必填", async () => {
    cycle.open(createTestBook());
    const { status, json } = await createRef(app, { name: "纯本地笔记", data: { type: "material" } });
    expect(status).toBe(201);
    const id = json.data.id;
    expect(json.data.data).toEqual({ type: "material" });
    expect(refDocRow(id)).toBeUndefined();
    expect(await detailData(app, id)).toEqual({ type: "material" });
  });

  it("详情：data.content 从文档行装回（拆分的逆操作）", async () => {
    cycle.open(createTestBook());
    const { json } = await createRef(app, {
      name: "五行摘抄",
      data: { type: "摘抄", tags: ["五行"], content: REF_BLOCKS_JSON },
    });
    expect(await detailData(app, json.data.id)).toEqual({
      type: "摘抄",
      tags: ["五行"],
      content: REF_BLOCKS_JSON,
    });
  });

  it("更新不带 content：正文与文档行版本戳不动（行内改标题/分类/标签）", async () => {
    cycle.open(createTestBook());
    const { json } = await createRef(app, { name: "原标题", data: { type: "material", content: REF_BLOCKS_JSON } });
    const id = json.data.id;
    const before = refDocRow(id)!;
    await new Promise((r) => setTimeout(r, 5));

    const res = await app.request(`/api/v1/entity/reference/${id}`, apiRequest("PUT", { name: "新标题", data: { type: "理论" } }));
    expect(res.status).toBe(200);
    const entity = getCurrentProject()!.db.prepare("SELECT name, data FROM entities WHERE id = ?").get(id) as { name: string; data: string };
    expect(entity.name).toBe("新标题");
    expect(JSON.parse(entity.data)).toEqual({ type: "理论" });
    expect(refDocRow(id)).toEqual(before);
    expect((await detailData(app, id)).content).toBe(REF_BLOCKS_JSON);
  });

  it("存量行遗留 data.content：PUT 不带 content 时剔除旧键（正文行与其余字段不变）", async () => {
    cycle.open(createTestBook());
    const { json } = await createRef(app, { name: "存量文档", data: { type: "素材", content: REF_BLOCKS_JSON } });
    const id = json.data.id;
    const docBefore = refDocRow(id)!;
    getCurrentProject()!.db
      .prepare("UPDATE entities SET data = ? WHERE id = ?")
      .run(JSON.stringify({ type: "素材", content: REF_BLOCKS_JSON }), id);
    expect(entityData(id).content).toBe(REF_BLOCKS_JSON);

    const res = await app.request(`/api/v1/entity/reference/${id}`, apiRequest("PUT", { name: "改名", data: { type: "理论" } }));
    expect(res.status).toBe(200);
    expect(entityData(id)).toEqual({ type: "理论" });
    expect("content" in entityData(id)).toBe(false);
    expect(refDocRow(id)).toEqual(docBefore);
    expect(await detailData(app, id)).toEqual({ type: "理论", content: REF_BLOCKS_JSON });

    getCurrentProject()!.db
      .prepare("UPDATE entities SET data = ? WHERE id = ?")
      .run(JSON.stringify({ type: "理论", url: "https://example.com/b", content: "旧正文" }), id);
    expect(
      (await app.request(`/api/v1/entity/reference/${id}`, apiRequest("PUT", { name: "再改名" }))).status,
    ).toBe(200);
    expect(entityData(id)).toEqual({ type: "理论", url: "https://example.com/b" });
    expect(refDocRow(id)).toEqual(docBefore);
  });

  it("更新带 content：整篇覆盖 + 投影替换 + 版本戳推进（created_at 保留）；首写经 PUT 建行", async () => {
    cycle.open(createTestBook());
    const { json } = await createRef(app, { name: "摘抄", data: { content: REF_BLOCKS_JSON } });
    const id = json.data.id;
    const before = refDocRow(id)!;
    await new Promise((r) => setTimeout(r, 5));

    const next = JSON.stringify([{ id: "r9", type: "paragraph", content: [{ type: "text", text: "改稿" }] }]);
    const res = await app.request(`/api/v1/entity/reference/${id}`, apiRequest("PUT", { data: { content: next } }));
    expect(res.status).toBe(200);
    const after = refDocRow(id)!;
    expect(after.content).toBe(next);
    expect(after.content_text).toBe("改稿");
    expect(after.created_at).toBe(before.created_at);
    expect(after.updated_at).not.toBe(before.updated_at);
    expect(await detailData(app, id)).toEqual({ content: next });

    const { json: bare } = await createRef(app, { name: "无正文", data: { type: "素材" } });
    expect(refDocRow(bare.data.id)).toBeUndefined();
    expect(
      (await app.request(`/api/v1/entity/reference/${bare.data.id}`, apiRequest("PUT", { data: { content: "[]" } }))).status,
    ).toBe(200);
    expect(refDocRow(bare.data.id)!.content).toBe("[]");
    expect(refDocRow(bare.data.id)!.content_text).toBe("");
  });

  it("坏 content → 400 VALIDATION_ERROR（非 JSON / 非数组 / 元素非对象 / 非字符串），不落库", async () => {
    cycle.open(createTestBook());
    const badContents: unknown[] = ["not json", "{}", "[1]", 42];
    for (const content of badContents) {
      const res = await app.request("/api/v1/entity/reference", apiRequest("POST", { name: "坏正文", data: { content } }));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    }
    expect((getCurrentProject()!.db.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c).toBe(0);
    expect((getCurrentProject()!.db.prepare("SELECT COUNT(*) AS c FROM document_records").get() as { c: number }).c).toBe(0);

    const { json } = await createRef(app, { name: "正常", data: { type: "素材", content: REF_BLOCKS_JSON } });
    const bad = await app.request(`/api/v1/entity/reference/${json.data.id}`, apiRequest("PUT", { data: { type: "理论", content: "not json" } }));
    expect(bad.status).toBe(400);
    expect(refDocRow(json.data.id)!.content).toBe(REF_BLOCKS_JSON);
    expect(await detailData(app, json.data.id)).toEqual({ type: "素材", content: REF_BLOCKS_JSON });
  });

  it("软删 → 还原 → purge 的文档行生命周期（软删保留、purge 物理删）", async () => {
    cycle.open(createTestBook());
    const { json } = await createRef(app, { name: "回收站验证", data: { content: REF_BLOCKS_JSON } });
    const id = json.data.id;

    expect((await app.request(`/api/v1/trash/entity/reference/${id}`, { method: "DELETE", headers: HOST_HEADERS })).status).toBe(400);
    expect(refDocRow(id)).not.toBeUndefined();

    expect((await app.request(`/api/v1/entity/reference/${id}`, { method: "DELETE", headers: HOST_HEADERS })).status).toBe(200);
    expect((await app.request(`/api/v1/entity/reference/${id}`, { headers: HOST_HEADERS })).status).toBe(404);
    expect(refDocRow(id)!.content).toBe(REF_BLOCKS_JSON);

    expect((await app.request(`/api/v1/trash/entity/reference/${id}/restore`, { method: "POST", headers: HOST_HEADERS })).status).toBe(200);
    expect((await detailData(app, id)).content).toBe(REF_BLOCKS_JSON);

    await app.request(`/api/v1/entity/reference/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect((await app.request(`/api/v1/trash/entity/reference/${id}`, { method: "DELETE", headers: HOST_HEADERS })).status).toBe(200);
    expect(refDocRow(id)).toBeUndefined();
    expect((getCurrentProject()!.db.prepare("SELECT COUNT(*) AS c FROM entities WHERE id = ?").get(id) as { c: number }).c).toBe(0);
  });

  it("列表摘要：content = 投影纯文本截断 120 字（非块 JSON 片段）", async () => {
    cycle.open(createTestBook());
    const long = "长".repeat(200);
    await createRef(app, { name: "短篇", data: { type: "摘抄", content: REF_BLOCKS_JSON } });
    await createRef(app, { name: "长篇", data: { type: "素材", content: JSON.stringify([{ id: "r1", type: "paragraph", content: [{ type: "text", text: long }] }]) } });
    await createRef(app, { name: "无正文", data: { type: "素材" } });

    const res = await app.request("/api/v1/entity/reference", { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { items: Array<{ name: string; summary: Record<string, unknown> }> } };
    const summaryOf = (name: string): Record<string, unknown> => body.data.items.find((i) => i.name === name)!.summary;
    expect(summaryOf("短篇")).toEqual({ type: "摘抄", content: REF_PLAIN_MD });
    expect(summaryOf("长篇")).toEqual({ type: "素材", content: "长".repeat(120) });
    expect(summaryOf("无正文")).toEqual({ type: "素材" });
    expect(JSON.stringify(body)).not.toContain('"r1"');
  });
});

describe("event 时间轴", () => {
  async function createEvent(app: Hono, name: string, data?: Record<string, unknown>): Promise<{ id: string }> {
    const res = await app.request(`/api/v1/entity/event`, apiRequest("POST", { name, ...(data ? { data } : {}) }));
    expect(res.status).toBe(201);
    return (await res.json()).data as { id: string };
  }

  async function eventIds(app: Hono): Promise<string[]> {
    const res = await app.request("/api/v1/entity/event", { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { items: Array<{ id: string }> } };
    return body.data.items.map((i) => i.id);
  }

  it("泛型 CRUD：创建（data 精校验）→ 列表（summary 三字段）→ 详情 → 更新 → 软删 → 回收站还原", async () => {
    cycle.open(createTestBook());
    const { id } = await createEvent(app, "藏经阁发现玉佩", {
      description: "张三在藏经阁发现玉佩",
      tags: ["主线", "伏笔"],
    });
    expect(id).toMatch(/^ev-/);
    const bad = await app.request("/api/v1/entity/event", apiRequest("POST", { name: "坏事件", data: { tags: "主线" } }));
    expect(bad.status).toBe(400);
    const listRes = await app.request("/api/v1/entity/event", { headers: HOST_HEADERS });
    const listBody = (await listRes.json()) as { data: { items: Array<Record<string, unknown>>; total: number } };
    expect(listBody.data.total).toBe(1);
    expect(listBody.data.items[0].summary).toEqual({
      description: "张三在藏经阁发现玉佩",
      tags: ["主线", "伏笔"],
    });
    const detailRes = await app.request(`/api/v1/entity/event/${id}`, { headers: HOST_HEADERS });
    const detailBody = (await detailRes.json()) as { data: Record<string, unknown> };
    expect(detailBody.data).toMatchObject({ id, type: "event", name: "藏经阁发现玉佩", deltaCount: 0 });
    expect((detailBody.data.data as Record<string, unknown>).description).toBe("张三在藏经阁发现玉佩");
    expect(detailBody.data.relations).toEqual([]);
    const upd = await app.request(`/api/v1/entity/event/${id}`, apiRequest("PUT", { data: { description: "玉佩被夺" } }));
    expect(upd.status).toBe(200);
    const detail2 = await app.request(`/api/v1/entity/event/${id}`, { headers: HOST_HEADERS });
    const body2 = (await detail2.json()) as { data: { data: Record<string, unknown> } };
    expect(body2.data.data).toEqual({ description: "玉佩被夺", tags: ["主线", "伏笔"] });
    const del = await app.request(`/api/v1/entity/event/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(del.status).toBe(200);
    expect(await eventIds(app)).toEqual([]);
    const trash = await app.request("/api/v1/trash", { headers: HOST_HEADERS });
    const trashBody = (await trash.json()) as { data: { entities: Array<{ id: string; type: string }> } };
    expect(trashBody.data.entities.some((e) => e.id === id && e.type === "event")).toBe(true);
    const restore = await app.request(`/api/v1/trash/entity/event/${id}/restore`, { method: "POST", headers: HOST_HEADERS });
    expect(restore.status).toBe(200);
    expect(await eventIds(app)).toEqual([id]);
  });

  it("move：正常重排（全局线性序）——移动后列表按新序，sort/order 参数不参与事件排序", async () => {
    cycle.open(createTestBook());
    const e0 = (await createEvent(app, "事件0")).id;
    const e2 = (await createEvent(app, "事件2")).id;
    const initial = await eventIds(app);
    expect(initial).toHaveLength(2);
    const mv = await app.request(`/api/v1/entity/event/${e2}/move`, apiRequest("PUT", { order: 0 }));
    expect(mv.status).toBe(200);
    expect((await mv.json()) as { data: { moved: boolean } }).toMatchObject({ data: { moved: true } });
    expect(await eventIds(app)).toEqual([e2, ...initial.filter((i) => i !== e2)]);
    const desc = await app.request("/api/v1/entity/event?sort=created_at&order=desc", { headers: HOST_HEADERS });
    const descBody = (await desc.json()) as { data: { items: Array<{ id: string }> } };
    expect(descBody.data.items.map((i) => i.id)).toEqual([e2, ...initial.filter((i) => i !== e2)]);
    await app.request(`/api/v1/entity/event/${e0}/move`, apiRequest("PUT", { order: 2 }));
    const after = await eventIds(app);
    expect(after[after.length - 1]).toBe(e0);
  });

  it("move：clamp 超大→末尾；负数被 schema 拒绝（z.min(0)，db 层 clamp 负数由测试覆盖）", async () => {
    cycle.open(createTestBook());
    const e0 = (await createEvent(app, "事件0")).id;
    const e2 = (await createEvent(app, "事件2")).id;
    await app.request(`/api/v1/entity/event/${e2}/move`, apiRequest("PUT", { order: 999 }));
    const ids = await eventIds(app);
    expect(ids[ids.length - 1]).toBe(e2);
    const neg = await app.request(`/api/v1/entity/event/${e0}/move`, apiRequest("PUT", { order: -1 }));
    expect(neg.status).toBe(400);
    expect(((await neg.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    expect((await app.request(`/api/v1/entity/event/${e0}/move`, apiRequest("PUT", {}))).status).toBe(400);
    expect((await app.request(`/api/v1/entity/event/${e0}/move`, apiRequest("PUT", { order: 0, extra: 1 }))).status).toBe(400);
  });

  it("move：404（不存在 id / 已软删 id）；端点仅 event——非 event 类型路径 404", async () => {
    cycle.open(createTestBook());
    expect(
      (await app.request("/api/v1/entity/event/ev-nope/move", apiRequest("PUT", { order: 0 }))).status,
    ).toBe(404);
    const { id } = await createEvent(app, "将删事件");
    await app.request(`/api/v1/entity/event/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(
      (await app.request(`/api/v1/entity/event/${id}/move`, apiRequest("PUT", { order: 0 }))).status,
    ).toBe(404);
    const { id: charId } = await createCharacter(app, "张三");
    expect(
      (await app.request(`/api/v1/entity/character/${charId}/move`, apiRequest("PUT", { order: 0 }))).status,
    ).toBe(404);
  });

  it("occurs_in 关系链路：event → outline_node 建立 → 软删 event 后不可见 → 还原恢复", async () => {
    cycle.open(createTestBook());
    const { id: evId } = await createEvent(app, "玉佩事件");
    const volRes = await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "第一卷", parent_id: "root" }));
    expect(volRes.status).toBe(201);
    const volId = ((await volRes.json()) as { data: { id: string } }).data.id;
    const nodeRes = await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "第一章", parent_id: volId }));
    expect(nodeRes.status).toBe(201);
    const nodeId = ((await nodeRes.json()) as { data: { id: string } }).data.id;
    const relRes = await app.request("/api/v1/relation", apiRequest("POST", {
      source_type: "event",
      source_id: evId,
      target_type: "outline_node",
      target_id: nodeId,
      relation_type: "occurs_in",
    }));
    expect(relRes.status).toBe(201);
    const q1 = await app.request(`/api/v1/relation?source_id=${evId}&depth=1`, { headers: HOST_HEADERS });
    const q1Body = (await q1.json()) as { data: { relations: Array<Record<string, unknown>> } };
    expect(q1Body.data.relations).toHaveLength(1);
    expect(q1Body.data.relations[0]).toMatchObject({
      sourceId: evId,
      targetId: nodeId,
      relationType: "occurs_in",
      sourceName: "玉佩事件",
    });
    await app.request(`/api/v1/entity/event/${evId}`, { method: "DELETE", headers: HOST_HEADERS });
    const q2 = await app.request(`/api/v1/relation?source_id=${evId}&depth=1`, { headers: HOST_HEADERS });
    expect(((await q2.json()) as { data: { relations: unknown[] } }).data.relations).toEqual([]);
    await app.request(`/api/v1/trash/entity/event/${evId}/restore`, { method: "POST", headers: HOST_HEADERS });
    const q3 = await app.request(`/api/v1/relation?source_id=${evId}&depth=1`, { headers: HOST_HEADERS });
    expect(((await q3.json()) as { data: { relations: unknown[] } }).data.relations).toHaveLength(1);
  });
});

describe("timepoint 时间轴", () => {
  async function createEvent(app: Hono, name: string): Promise<{ id: string }> {
    const res = await app.request(`/api/v1/entity/event`, apiRequest("POST", { name }));
    expect(res.status).toBe(201);
    return (await res.json()).data as { id: string };
  }

  async function createTimepoint(app: Hono, name: string): Promise<{ id: string }> {
    const res = await app.request(`/api/v1/entity/timepoint`, apiRequest("POST", { name }));
    expect(res.status).toBe(201);
    return (await res.json()).data as { id: string };
  }

  async function timepointIds(app: Hono): Promise<string[]> {
    const res = await app.request("/api/v1/entity/timepoint", { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { items: Array<{ id: string }> } };
    return body.data.items.map((i) => i.id);
  }

  async function occursAtOf(app: Hono, eventId: string): Promise<Array<Record<string, unknown>>> {
    const res = await app.request(`/api/v1/relation?target_id=${eventId}&relation_type=occurs_at&depth=1`, { headers: HOST_HEADERS, });
    const body = (await res.json()) as { data: { relations: Array<Record<string, unknown>> } };
    return body.data.relations;
  }

  it("timepoint move：正常重排（全局线性序）——移动后列表按新序，拖拽时间点不改其下事件序（双独立线性序）", async () => {
    cycle.open(createTestBook());
    const tp0 = (await createTimepoint(app, "拂晓")).id;
    const tp2 = (await createTimepoint(app, "黄昏")).id;
    const initial = await timepointIds(app);
    expect(initial).toHaveLength(2);
    const mv = await app.request(`/api/v1/entity/timepoint/${tp2}/move`, apiRequest("PUT", { order: 0 }));
    expect(mv.status).toBe(200);
    expect((await mv.json()) as { data: { moved: boolean } }).toMatchObject({ data: { moved: true } });
    expect(await timepointIds(app)).toEqual([tp2, tp0]);
    const desc = await app.request("/api/v1/entity/timepoint?sort=created_at&order=desc", { headers: HOST_HEADERS });
    const descBody = (await desc.json()) as { data: { items: Array<{ id: string }> } };
    expect(descBody.data.items.map((i) => i.id)).toEqual([tp2, tp0]);
  });

  it("timepoint move：clamp 超大→末尾；负数/缺 order/未知键 → 400；404（不存在/已软删）；专端点仅 timepoint", async () => {
    cycle.open(createTestBook());
    const tp0 = (await createTimepoint(app, "拂晓")).id;
    const tp2 = (await createTimepoint(app, "黄昏")).id;
    await app.request(`/api/v1/entity/timepoint/${tp2}/move`, apiRequest("PUT", { order: 999 }));
    const ids = await timepointIds(app);
    expect(ids[ids.length - 1]).toBe(tp2);
    const neg = await app.request(`/api/v1/entity/timepoint/${tp0}/move`, apiRequest("PUT", { order: -1 }));
    expect(neg.status).toBe(400);
    expect(((await neg.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    expect((await app.request(`/api/v1/entity/timepoint/${tp0}/move`, apiRequest("PUT", {}))).status).toBe(400);
    expect(
      (await app.request(`/api/v1/entity/timepoint/${tp0}/move`, apiRequest("PUT", { order: 0, extra: 1 }))).status,
    ).toBe(400);
    expect((await app.request("/api/v1/entity/timepoint/tp-nope/move", apiRequest("PUT", { order: 0 }))).status).toBe(404);
    const { id } = await createTimepoint(app, "将删时间点");
    await app.request(`/api/v1/entity/timepoint/${id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect((await app.request(`/api/v1/entity/timepoint/${id}/move`, apiRequest("PUT", { order: 0 }))).status).toBe(404);
    const { id: charId } = await createCharacter(app, "张三");
    expect(
      (await app.request(`/api/v1/entity/character/${charId}/move`, apiRequest("PUT", { order: 0 }))).status,
    ).toBe(404);
  });

  it("move_to：跨组挂载 + 重排一次提交——旧挂载移除、新挂载建立、事件全局序重排", async () => {
    cycle.open(createTestBook());
    const tp0 = (await createTimepoint(app, "拂晓")).id;
    const tp1 = (await createTimepoint(app, "黄昏")).id;
    const e0 = (await createEvent(app, "事件0")).id;
    const e1 = (await createEvent(app, "事件1")).id;
    const mount = await app.request("/api/v1/relation", apiRequest("POST", {
      source_type: "timepoint",
      source_id: tp0,
      target_type: "event",
      target_id: e0,
      relation_type: "occurs_at",
    }));
    expect(mount.status).toBe(201);
    const oldRelId = ((await mount.json()) as { data: { id: string } }).data.id;
    const mv = await app.request(`/api/v1/entity/event/${e0}/move_to`, apiRequest("POST", { timepoint_id: tp1, order: 1 }));
    expect(mv.status).toBe(200);
    expect((await mv.json()) as { data: { moved: boolean } }).toMatchObject({ data: { moved: true } });
    const rels = await occursAtOf(app, e0);
    expect(rels).toHaveLength(1);
    expect(rels[0]).toMatchObject({ sourceId: tp1, relationType: "occurs_at" });
    expect(rels[0].id).not.toBe(oldRelId);
    const evRes = await app.request("/api/v1/entity/event", { headers: HOST_HEADERS });
    const evBody = (await evRes.json()) as { data: { items: Array<{ id: string }> } };
    expect(evBody.data.items.map((i) => i.id)).toEqual([e1, e0]);
  });

  it("move_to：同 timepoint 幂等——挂载关系保留（id 不变），仅重排", async () => {
    cycle.open(createTestBook());
    const tp0 = (await createTimepoint(app, "拂晓")).id;
    const e0 = (await createEvent(app, "事件0")).id;
    const mount = await app.request("/api/v1/relation", apiRequest("POST", {
      source_type: "timepoint",
      source_id: tp0,
      target_type: "event",
      target_id: e0,
      relation_type: "occurs_at",
    }));
    const relId = ((await mount.json()) as { data: { id: string } }).data.id;
    const mv = await app.request(`/api/v1/entity/event/${e0}/move_to`, apiRequest("POST", { timepoint_id: tp0, order: 0 }));
    expect(mv.status).toBe(200);
    const rels = await occursAtOf(app, e0);
    expect(rels).toHaveLength(1);
    expect(rels[0].id).toBe(relId);
    expect(rels[0].sourceId).toBe(tp0);
  });

  it("move_to：timepoint_id=null 移到未挂载区——旧挂载移除、仅重排", async () => {
    cycle.open(createTestBook());
    const tp0 = (await createTimepoint(app, "拂晓")).id;
    const e0 = (await createEvent(app, "事件0")).id;
    await app.request("/api/v1/relation", apiRequest("POST", {
      source_type: "timepoint",
      source_id: tp0,
      target_type: "event",
      target_id: e0,
      relation_type: "occurs_at",
    }));
    expect(await occursAtOf(app, e0)).toHaveLength(1);
    const mv = await app.request(`/api/v1/entity/event/${e0}/move_to`, apiRequest("POST", { timepoint_id: null, order: 0 }));
    expect(mv.status).toBe(200);
    expect(await occursAtOf(app, e0)).toEqual([]);
    const evRes = await app.request("/api/v1/entity/event", { headers: HOST_HEADERS });
    const evBody = (await evRes.json()) as { data: { items: Array<{ id: string }> } };
    expect(evBody.data.items[0].id).toBe(e0);
  });

  it("move_to：404（事件不存在/已软删）；400（timepoint 不存在/已软删，事务回滚旧挂载不丢）", async () => {
    cycle.open(createTestBook());
    const tp0 = (await createTimepoint(app, "拂晓")).id;
    const e0 = (await createEvent(app, "事件0")).id;
    await app.request("/api/v1/relation", apiRequest("POST", {
      source_type: "timepoint",
      source_id: tp0,
      target_type: "event",
      target_id: e0,
      relation_type: "occurs_at",
    }));
    expect(
      (await app.request("/api/v1/entity/event/ev-nope/move_to", apiRequest("POST", { timepoint_id: tp0, order: 0 }))).status,
    ).toBe(404);
    await app.request(`/api/v1/entity/event/${e0}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(
      (await app.request(`/api/v1/entity/event/${e0}/move_to`, apiRequest("POST", { timepoint_id: tp0, order: 0 }))).status,
    ).toBe(404);
    await app.request(`/api/v1/trash/entity/event/${e0}/restore`, { method: "POST", headers: HOST_HEADERS });
    const bad = await app.request(`/api/v1/entity/event/${e0}/move_to`, apiRequest("POST", { timepoint_id: "tp-999", order: 0 }));
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    const rels = await occursAtOf(app, e0);
    expect(rels).toHaveLength(1);
    expect(rels[0].sourceId).toBe(tp0);
    const tp1 = (await createTimepoint(app, "黄昏")).id;
    await app.request(`/api/v1/entity/timepoint/${tp1}`, { method: "DELETE", headers: HOST_HEADERS });
    const soft = await app.request(`/api/v1/entity/event/${e0}/move_to`, apiRequest("POST", { timepoint_id: tp1, order: 0 }));
    expect(soft.status).toBe(400);
    expect(await occursAtOf(app, e0)).toHaveLength(1);
    expect(
      (await app.request(`/api/v1/entity/event/${e0}/move_to`, apiRequest("POST", { order: 0 }))).status,
    ).toBe(400);
    expect(
      (await app.request(`/api/v1/entity/event/${e0}/move_to`, apiRequest("POST", { timepoint_id: tp0, order: -1 }))).status,
    ).toBe(400);
  });
});

describe("设定 move（同级重排 / 改父 + 重排复合写）", () => {
  async function createSetting(app: Hono, name: string): Promise<string> {
    const res = await app.request("/api/v1/entity/setting", apiRequest("POST", { name }));
    expect(res.status).toBe(201);
    return ((await res.json()) as { data: { id: string } }).data.id;
  }
  async function addEdge(app: Hono, childId: string, parentId: string): Promise<void> {
    const res = await app.request(
      "/api/v1/relation",
      apiRequest("POST", {
        source_type: "setting",
        source_id: childId,
        target_type: "setting",
        target_id: parentId,
        relation_type: "belongs_to",
      }),
    );
    expect(res.status).toBe(201);
  }
  async function settingItems(app: Hono): Promise<Array<{ id: string; sortOrder?: number }>> {
    const res = await app.request("/api/v1/entity/setting?limit=200", { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { items: Array<{ id: string; sortOrder?: number }> } };
    return body.data.items;
  }

  it("同级重排：order 组内序；摘要 sortOrder 仅 setting 填充（character 稀疏）", async () => {
    cycle.open(createTestBook());
    const a = await createSetting(app, "A");
    const b = await createSetting(app, "B");
    const c = await createSetting(app, "C");
    const char = await createCharacter(app, "张三");
    const chars = (await (await app.request("/api/v1/entity/character", { headers: HOST_HEADERS })).json()) as {
      data: { items: Array<{ id: string; sortOrder?: number }> },
    };
    expect(chars.data.items.find((i) => i.id === char.id)!.sortOrder).toBeUndefined();
    const mv = await app.request(`/api/v1/entity/setting/${c}/move`, apiRequest("PUT", { parent_id: null, order: 0 }));
    expect(mv.status).toBe(200);
    expect(((await mv.json()) as { data: { moved: boolean } }).data).toEqual({ moved: true });
    const items = await settingItems(app);
    expect(items.find((i) => i.id === c)!.sortOrder).toBe(0);
    expect(items.find((i) => i.id === a)!.sortOrder).toBe(1);
    expect(items.find((i) => i.id === b)!.sortOrder).toBe(2);
  });

  it("改父 + 组首（复合写）：边变更 + 目标组重排；防环/自指/目标父缺失 → 400；不存在 → 404；schema 校验", async () => {
    cycle.open(createTestBook());
    const a = await createSetting(app, "A");
    const b = await createSetting(app, "B");
    const c = await createSetting(app, "C");
    await addEdge(app, b, a);
    await addEdge(app, c, a);
    const mv = await app.request(`/api/v1/entity/setting/${b}/move`, apiRequest("PUT", { parent_id: c, order: 0 }));
    expect(mv.status).toBe(200);
    const rels = (await (await app.request("/api/v1/relation?depth=1", { headers: HOST_HEADERS })).json()) as {
      data: { relations: Array<{ sourceId: string; targetId: string; relationType: string }> },
    };
    const edges = rels.data.relations
      .filter((r) => r.relationType === "belongs_to")
      .map((r) => r.sourceId + "->" + r.targetId);
    expect(edges).toContain(b + "->" + c);
    expect(edges).not.toContain(b + "->" + a);
    const cyc = await app.request(`/api/v1/entity/setting/${a}/move`, apiRequest("PUT", { parent_id: b, order: 0 }));
    expect(cyc.status).toBe(400);
    expect(((await cyc.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    const self = await app.request(`/api/v1/entity/setting/${a}/move`, apiRequest("PUT", { parent_id: a, order: 0 }));
    expect(self.status).toBe(400);
    const nop = await app.request(`/api/v1/entity/setting/${a}/move`, apiRequest("PUT", { parent_id: "set-nope", order: 0 }));
    expect(nop.status).toBe(400);
    const nf = await app.request("/api/v1/entity/setting/set-nope/move", apiRequest("PUT", { parent_id: null, order: 0 }));
    expect(nf.status).toBe(404);
    expect(
      (await app.request(`/api/v1/entity/setting/${a}/move`, apiRequest("PUT", { parent_id: null, order: -1 }))).status,
    ).toBe(400);
    expect(
      (await app.request(`/api/v1/entity/setting/${a}/move`, apiRequest("PUT", { parent_id: null, order: 0, extra: 1 }))).status,
    ).toBe(400);
  });
});

describe("GET /api/v1/entity/character/:id/mentions（人物正文提及）", () => {
  async function createOutlineNode(
    app: Hono,
    type: "volume" | "chapter",
    title: string,
    parent_id: string,
  ): Promise<{ id: string }> {
    const res = await app.request("/api/v1/outline", apiRequest("POST", { type, title, parent_id }));
    expect(res.status).toBe(201);
    return (await res.json()).data as { id: string };
  }

  function seedChapterText(chapterId: string, text: string): void {
    upsertDocument(getCurrentProject()!.db, {
      ownerKind: "chapter",
      ownerId: chapterId,
      content: "[]",
      contentText: text,
      now: "2026-11-01T00:00:00Z",
    });
  }

  async function getMentions(app: Hono, id: string, query = ""): Promise<Response> {
    return app.request(`/api/v1/entity/character/${id}/mentions${query}`, { headers: HOST_HEADERS, });
  }

  it("最长优先 + 章序 + first + 分页（limit / offset）", async () => {
    cycle.open(createTestBook());
    const vol = await createOutlineNode(app, "volume", "第一卷", "root");
    const ch1 = await createOutlineNode(app, "chapter", "第一章", vol.id);
    const ch2 = await createOutlineNode(app, "chapter", "第二章", vol.id);
    const gu = await createCharacter(app, "顾明");
    await createCharacter(app, "顾明远");
    seedChapterText(ch1.id, "顾明远看着顾明。");
    seedChapterText(ch2.id, "顾明又来了。");

    const res = await getMentions(app, gu.id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        items: Array<{ chapterId: string; chapterLabel: string; count: number; snippets: string[] }>;
        totalChapters: number;
        totalMentions: number;
        first: { chapterId: string; chapterLabel: string; chapterNumber: number } | null;
        indexable: boolean;
        hasMore: boolean;
      };
    };
    expect(body.data).toMatchObject({
      totalChapters: 2,
      totalMentions: 2,
      indexable: true,
      hasMore: false,
    });
    expect(body.data.items.map((item) => item.chapterId)).toEqual([ch1.id, ch2.id]);
    expect(body.data.items[0]).toMatchObject({ chapterLabel: "第1章", count: 1 });
    expect(body.data.items[0]!.snippets[0]).toContain("顾明远看着顾明");
    expect(body.data.first).toMatchObject({ chapterId: ch1.id, chapterLabel: "第1章", chapterNumber: 1 });

    const page1 = (await (await getMentions(app, gu.id, "?limit=1")).json()) as {
      data: { items: Array<{ chapterId: string }>; hasMore: boolean; totalChapters: number };
    };
    expect(page1.data.items.map((item) => item.chapterId)).toEqual([ch1.id]);
    expect(page1.data.hasMore).toBe(true);
    expect(page1.data.totalChapters).toBe(2);

    const page2 = (await (await getMentions(app, gu.id, "?limit=1&offset=1")).json()) as {
      data: { items: Array<{ chapterId: string }>; hasMore: boolean; totalChapters: number };
    };
    expect(page2.data.items.map((item) => item.chapterId)).toEqual([ch2.id]);
    expect(page2.data.hasMore).toBe(false);
    expect(page2.data.totalChapters).toBe(2);
  });

  it("软删章不参与；只剩可见章的命中", async () => {
    cycle.open(createTestBook());
    const vol = await createOutlineNode(app, "volume", "第一卷", "root");
    const ch1 = await createOutlineNode(app, "chapter", "第一章", vol.id);
    const ch2 = await createOutlineNode(app, "chapter", "第二章", vol.id);
    const gu = await createCharacter(app, "顾明");
    seedChapterText(ch1.id, "顾明在第一章。");
    seedChapterText(ch2.id, "顾明在第二章。");

    const deleted = await app.request(`/api/v1/outline/${ch1.id}`, { method: "DELETE", headers: HOST_HEADERS, });
    expect(deleted.status).toBe(200);

    const body = (await (await getMentions(app, gu.id)).json()) as {
      data: { items: Array<{ chapterId: string; chapterLabel: string }> };
    };
    expect(body.data.items).toHaveLength(1);
    expect(body.data.items[0]).toMatchObject({ chapterId: ch2.id, chapterLabel: "第1章" });
  });

  it("ASCII 边界：Ann 不命中 Anna", async () => {
    cycle.open(createTestBook());
    const vol = await createOutlineNode(app, "volume", "第一卷", "root");
    const ch = await createOutlineNode(app, "chapter", "第一章", vol.id);
    const ann = await createCharacter(app, "Ann");
    seedChapterText(ch.id, "Anna and Ann");

    const body = (await (await getMentions(app, ann.id)).json()) as {
      data: { items: Array<{ count: number }>; totalMentions: number };
    };
    expect(body.data.totalMentions).toBe(1);
    expect(body.data.items[0]!.count).toBe(1);
  });

  it("名称和别名都短于最小词长 → indexable:false", async () => {
    cycle.open(createTestBook());
    const vol = await createOutlineNode(app, "volume", "第一卷", "root");
    await createOutlineNode(app, "chapter", "第一章", vol.id);
    const short = await createCharacter(app, "甲", { alias: "乙" });

    const body = (await (await getMentions(app, short.id)).json()) as {
      data: { items: unknown[]; totalChapters: number; totalMentions: number; first: unknown; indexable: boolean };
    };
    expect(body.data).toMatchObject({
      items: [],
      totalChapters: 0,
      totalMentions: 0,
      first: null,
      indexable: false,
    });
  });

  it("非人物 / 已软删人物 → 404 ENTITY_NOT_FOUND；limit 越界 → 400", async () => {
    cycle.open(createTestBook());
    const setting = (await (
      await app.request("/api/v1/entity/setting", apiRequest("POST", { name: "某设定" }))
    ).json()) as { data: { id: string } };
    const gone = await createCharacter(app, "顾明");
    await app.request(`/api/v1/entity/character/${gone.id}`, { method: "DELETE", headers: HOST_HEADERS, });

    for (const id of [setting.data.id, gone.id, "char-nope"]) {
      const res = await getMentions(app, id);
      expect(res.status).toBe(404);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("ENTITY_NOT_FOUND");
    }

    const bad = await getMentions(app, gone.id, "?limit=201");
    expect(bad.status).toBe(404);
    const alive = await createCharacter(app, "顾明远");
    const badAlive = await getMentions(app, alive.id, "?limit=201");
    expect(badAlive.status).toBe(400);
    expect(((await badAlive.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
  });
});

describe("GET /api/v1/entity/directory（全量名录）", () => {
  it("三类全量 + alias + 地点 description；软删与其他类型不出现", async () => {
    cycle.open(createTestBook());
    const db = getCurrentProject()!.db;
    const char = createEntity(db, { type: "character", name: "温河清", data: { alias: " 阿河 ", description: "主角" } });
    const setting = createEntity(db, { type: "setting", name: "符纹", data: { description: "纹路" } });
    const loc = createEntity(db, { type: "location", name: "无相塔", data: { type: "塔", description: "塔内无风" } });
    const gone = createEntity(db, { type: "character", name: "删掉的人" });
    softDeleteEntity(db, gone.id, "2026-12-08T00:00:00Z");
    createEntity(db, { type: "hook", name: "不出现" });

    const res = await app.request("/api/v1/entity/directory", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { items: Array<{ id: string; name: string; type: string; alias?: string; summary: Record<string, unknown> }> };
    };
    expect(body.data.items.map((item) => item.id)).toEqual([char.id, setting.id, loc.id].sort());
    expect(body.data.items.find((item) => item.id === char.id)?.alias).toBe("阿河");
    expect(body.data.items.find((item) => item.id === loc.id)?.summary).toEqual({ type: "塔", description: "塔内无风" });
    expect(body.data.items.some((item) => item.name === "删掉的人")).toBe(false);
    expect(body.data.items.some((item) => item.name === "不出现")).toBe(false);
  });

  it("超过 MAX_ENTITY_LIST_LIMIT 仍全量；/entity/location 仍走列表", async () => {
    cycle.open(createTestBook());
    const db = getCurrentProject()!.db;
    for (let i = 0; i < 201; i += 1) createEntity(db, { type: "character", name: `角色${i}` });

    const res = await app.request("/api/v1/entity/directory", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { items: unknown[] } };
    expect(body.data.items).toHaveLength(201);

    const listRes = await app.request("/api/v1/entity/location", { headers: HOST_HEADERS });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { data: Record<string, unknown> };
    expect(listBody.data).toHaveProperty("offset");
  });
});
