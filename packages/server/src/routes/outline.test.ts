import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Hono } from "hono";
import { insertAnnotation, listAnnotationsByChapter, SCHEMA_VERSION, readOutlineFile, upsertDocument, writeOutlineFile } from "@whispering233/ai-editor-db";
import { MAX_NODE_SUMMARY_CHARS } from "@whispering233/ai-editor-shared";
import { getCurrentProject } from "../project-context.js";
import { apiRequest, createTestApp, createTestBook, HOST_HEADERS, projectCycle } from "../test-support/index.js";
import { expectHttpError, type HttpErrorCase } from "../test-support/http-error-table.js";
import { outlineRoutes } from "./outline.js";
import { trashRoutes } from "./trash.js";
import { annotationRoutes } from "./annotation.js";

const T0 = "2026-08-01T10:00:00Z";

const cycle = projectCycle();
const app = createTestApp([
  { path: "/api/v1/outline", routes: outlineRoutes },
  { path: "/api/v1/trash", routes: trashRoutes },
  { path: "/api/v1/annotation", routes: annotationRoutes },
]);

async function openProject(): Promise<string> {
  return cycle.open(createTestBook()).root;
}

describe("POST /outline 创建（严格三层）", () => {
  it("三层合法创建：volume 挂 root → chapter 挂 volume → scene 挂 chapter，201 + 字段正确", async () => {
    await openProject();

    const volRes = await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "第一卷", parent_id: "root" }));
    expect(volRes.status).toBe(201);
    const vol = (await volRes.json()).data;
    expect(vol.id).toMatch(/^vol-/);
    expect(vol.parentId).toBe("root");

    const chRes = await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "第一章", parent_id: vol.id }));
    expect(chRes.status).toBe(201);
    const ch = (await chRes.json()).data;
    expect(ch.id).toMatch(/^ch-/);

    const scRes = await app.request("/api/v1/outline", apiRequest("POST", { type: "scene", title: "场景一", parent_id: ch.id, summary: "描述" }));
    expect(scRes.status).toBe(201);
    expect((await scRes.json()).data.id).toMatch(/^sc-/);
  });

  it("scene 挂 volume → 400 VALIDATION_ERROR（严格三层）", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;

    const res = await app.request("/api/v1/outline", apiRequest("POST", { type: "scene", title: "x", parent_id: vol.id }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it.each([
    { name: "chapter 挂 root → 400 VALIDATION_ERROR（2026-09：root 仅接纳卷，章只挂卷）", method: "POST", path: "/api/v1/outline", body: { type: "chapter", title: "直挂章", parent_id: "root" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "父节点不存在 → 400 OUTLINE_NODE_NOT_FOUND", method: "POST", path: "/api/v1/outline", body: { type: "volume", title: "x", parent_id: "vol-999" }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: null },
    { name: "缺 parent_id → 400 VALIDATION_ERROR（schema 层）", method: "POST", path: "/api/v1/outline", body: { type: "volume", title: "x" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await openProject();
    await expectHttpError(app, row);
  });
});

describe("GET /outline 整树", () => {
  async function seedTree(app: Hono): Promise<{ vol: string; ch: string; sc: string }> {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "第一卷", parent_id: "root" }))).json()).data;
    const ch = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "第一章", parent_id: vol.id }))).json()).data;
    const sc = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "scene", title: "场景一", parent_id: ch.id }))).json()).data;
    return { vol: vol.id, ch: ch.id, sc: sc.id };
  }

  it("返回 camelCase 树（schemaVersion/updatedAt），严格三层结构", async () => {
    await seedTree(app);
    const res = await app.request("/api/v1/outline", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.id).toBe("root");
    expect(body.data.schemaVersion).toBe(SCHEMA_VERSION);
    const vol = body.data.children[0];
    expect(vol.type).toBe("volume");
    expect(vol.updatedAt).toBeTruthy();
    expect(vol.children[0].type).toBe("chapter");
    expect(vol.children[0].children[0].type).toBe("scene");
  });

  it("软删节点默认过滤：卷软删后整棵子树不出现在常规查询", async () => {
    const { vol } = await seedTree(app);
    const delRes = await app.request(`/api/v1/outline/${vol}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(delRes.status).toBe(200);

    const res = await app.request("/api/v1/outline", { headers: HOST_HEADERS });
    expect((await res.json()).data.children).toEqual([]);
  });

  it("存量根级章：整树 type 正确（server 侧映射规避 shared 硬编码，冒烟发现）", async () => {
    const dir = await openProject();
    const tree = readOutlineFile(dir);
    tree.children.push({
      id: "ch-legacy",
      type: "chapter",
      title: "直挂章",
      updated_at: T0,
      children: [{ id: "sc-legacy", type: "scene", title: "场景", updated_at: T0 }],
    });
    writeOutlineFile(dir, tree);

    const res = await app.request("/api/v1/outline", { headers: HOST_HEADERS });
    const body = await res.json();
    const rootChild = body.data.children[0];
    expect(rootChild.type).toBe("chapter");
    expect(rootChild.title).toBe("直挂章");
    expect(rootChild.children[0].type).toBe("scene");
  });

  it("with_metadata=true 联查统计：hookCount/charCount/deltaCount 数值返回（空库为 0）", async () => {
    const { vol } = await seedTree(app);
    const project = getCurrentProject()!;
    project.db.prepare(
      "INSERT INTO delta_records (id, node_id, target_type, target_id, changes, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("delta-1", vol, "character", "char-1", "[]", "测试", T0, T0);
    project.db.prepare(
      "INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("rel-1", "character", "char-1", "outline_node", vol, "appears_in", T0, T0);

    const res = await app.request("/api/v1/outline?with_metadata=true", { headers: HOST_HEADERS });
    const body = await res.json();
    const volNode = body.data.children[0];
    expect(volNode.metadata).toEqual({ hookCount: 0, charCount: 1, deltaCount: 1 });
    const res2 = await app.request("/api/v1/outline", { headers: HOST_HEADERS });
    expect((await res2.json()).data.children[0].metadata).toBeUndefined();
  });

  it("with_metadata=true：章 textLength = 正文投影长度（无文档 = 0；仅章节点有该字段）", async () => {
    const { vol, ch } = await seedTree(app);
    const ch2 = (await (await app.request("/api/v1/outline", {
      method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ type: "chapter", title: "第二章", parent_id: vol }),
    })).json()).data.id;
    upsertDocument(getCurrentProject()!.db, {
      ownerKind: "chapter", ownerId: ch, content: "[]", contentText: "正文两字", now: T0,
    });

    const body = (await (await app.request("/api/v1/outline?with_metadata=true", { headers: HOST_HEADERS })).json()).data;
    const volNode = body.children[0];
    expect(volNode.children[0].metadata.textLength).toBe("正文两字".length);
    expect(volNode.children[1].metadata.textLength).toBe(0);
    expect(volNode.metadata.textLength).toBeUndefined();
    expect(volNode.children[0].children[0].metadata.textLength).toBeUndefined();

    expect(volNode.children[0].metadata.documentUpdatedAt).toBe(T0);
    expect(volNode.children[1].metadata.documentUpdatedAt).toBeUndefined();
    expect(volNode.metadata.documentUpdatedAt).toBeUndefined();
    expect(volNode.children[0].children[0].metadata.documentUpdatedAt).toBeUndefined();

    const later = "2026-08-02T10:00:00Z";
    upsertDocument(getCurrentProject()!.db, {
      ownerKind: "chapter", ownerId: ch2, content: "[]", contentText: "后一章", now: later,
    });
    const again = (await (await app.request("/api/v1/outline?with_metadata=true", { headers: HOST_HEADERS })).json()).data;
    expect(again.children[0].children[0].metadata.documentUpdatedAt).toBe(T0);
    expect(again.children[0].children[1].metadata.documentUpdatedAt).toBe(later);
    upsertDocument(getCurrentProject()!.db, {
      ownerKind: "reference", ownerId: "ref-1", content: "[]", contentText: "参考", now: later,
    });
    const withRef = (await (await app.request("/api/v1/outline?with_metadata=true", { headers: HOST_HEADERS })).json()).data;
    expect(withRef.children[0].children[1].metadata.documentUpdatedAt).toBe(later);
  });
});

describe("更新/移动/路径", () => {
  it("PUT 更新 title/summary → updated:true，GET 树反映新值", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "旧名", parent_id: "root" }))).json()).data;

    const res = await app.request(`/api/v1/outline/${vol.id}`, apiRequest("PUT", { title: "新名", summary: "描述" }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ updated: true });

    const tree = (await (await app.request("/api/v1/outline", { headers: HOST_HEADERS })).json()).data;
    expect(tree.children[0].title).toBe("新名");
  });

  it("POST summary 超上限 → 400 VALIDATION_ERROR（fields 含 summary）；上限值成功", async () => {
    await openProject();
    const atLimit = "字".repeat(MAX_NODE_SUMMARY_CHARS);
    const body = (summary: string) => ({ type: "volume", title: "卷", parent_id: "root", summary });

    const okRes = await app.request("/api/v1/outline", apiRequest("POST", body(atLimit)));
    expect(okRes.status).toBe(201);

    const badRes = await app.request("/api/v1/outline", apiRequest("POST", body(atLimit + "字")));
    expect(badRes.status).toBe(400);
    const err = await badRes.json();
    expect(err.error.code).toBe("VALIDATION_ERROR");
    expect(err.error.fields).toContain("summary");
  });

  it("PUT summary 超上限 → 400；历史超长摘要可读，只改标题仍 200", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;
    const atLimit = "字".repeat(MAX_NODE_SUMMARY_CHARS);

    const okRes = await app.request(`/api/v1/outline/${vol.id}`, apiRequest("PUT", { summary: atLimit }));
    expect(okRes.status).toBe(200);

    const badRes = await app.request(`/api/v1/outline/${vol.id}`, apiRequest("PUT", { summary: atLimit + "字" }));
    expect(badRes.status).toBe(400);
    const err = await badRes.json();
    expect(err.error.code).toBe("VALIDATION_ERROR");
    expect(err.error.fields).toContain("summary");

    const dir = getCurrentProject()!.root;
    const tree = readOutlineFile(dir);
    tree.children[0]!.summary = "旧".repeat(MAX_NODE_SUMMARY_CHARS + 100);
    writeOutlineFile(dir, tree);

    const getRes = await app.request("/api/v1/outline", { headers: HOST_HEADERS });
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.data.children[0].summary.length).toBeGreaterThan(MAX_NODE_SUMMARY_CHARS);

    const titleRes = await app.request(`/api/v1/outline/${vol.id}`, apiRequest("PUT", { title: "只改标题" }));
    expect(titleRes.status).toBe(200);
  });

  it.each([
    { name: "PUT 更新不存在的节点 → 404 OUTLINE_NODE_NOT_FOUND", method: "PUT", path: "/api/v1/outline/sc-999", body: { title: "x" }, status: 404, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await openProject();
    await expectHttpError(app, row);
  });

  it("PUT move 跨父移动 → moved/previousParentId/newParentId；scene 移 volume → 400", async () => {
    await openProject();
    const v1 = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷一", parent_id: "root" }))).json()).data;
    const v2 = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷二", parent_id: "root" }))).json()).data;
    const ch = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "章", parent_id: v1.id }))).json()).data;

    const res = await app.request(`/api/v1/outline/${ch.id}/move`, apiRequest("PUT", { parent_id: v2.id, order: 0 }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ moved: true, previousParentId: v1.id, newParentId: v2.id });

    const sc = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "scene", title: "场景", parent_id: ch.id }))).json()).data;
    const bad = await app.request(`/api/v1/outline/${sc.id}/move`, apiRequest("PUT", { parent_id: v1.id, order: 0 }));
    expect(bad.status).toBe(400);
  });

});

describe("软删与回收站", () => {
  async function seedBranch(app: Hono): Promise<{ vol: string; ch: string; sc: string; ch2: string }> {
    await openProject();
    const post = async (body: Record<string, unknown>): Promise<{ id: string }> =>
      (await (await app.request("/api/v1/outline", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify(body) })).json()).data;
    const vol = await post({ type: "volume", title: "第一卷", parent_id: "root" });
    const ch = await post({ type: "chapter", title: "第一章", parent_id: vol.id });
    const sc = await post({ type: "scene", title: "场景一", parent_id: ch.id });
    const ch2 = await post({ type: "chapter", title: "第二章", parent_id: vol.id });
    return { vol: vol.id, ch: ch.id, sc: sc.id, ch2: ch2.id };
  }

  function seedNodeRecords(ids: string[]): void {
    const project = getCurrentProject()!;
    const insertRel = project.db.prepare(
      "INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const insertDelta = project.db.prepare(
      "INSERT INTO delta_records (id, node_id, target_type, target_id, changes, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const id of ids) {
      insertRel.run(`rel-${id}`, "outline_node", id, "character", "char-1", "appears_in", T0, T0);
      insertDelta.run(`delta-${id}`, id, "character", "char-1", "[]", "测试", T0, T0);
    }
  }

  function softDeleteFlags(ids: string[]): Record<string, { relation: string | null; delta: string | null }> {
    const project = getCurrentProject()!;
    const rel = project.db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?");
    const delta = project.db.prepare("SELECT deleted_at FROM delta_records WHERE id = ?");
    return Object.fromEntries(
      ids.map((id) => [
        id,
        {
          relation: (rel.get(`rel-${id}`) as { deleted_at: string | null }).deleted_at,
          delta: (delta.get(`delta-${id}`) as { deleted_at: string | null }).deleted_at,
        },
      ]),
    );
  }

  it("DELETE 软删：cascaded.children 计数；节点本体保留（回收站列表可见）", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;
    const ch = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "章", parent_id: vol.id }))).json()).data;
    const sc = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "scene", title: "场景", parent_id: ch.id }))).json()).data;

    const res = await app.request(`/api/v1/outline/${vol.id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      deleted: true,
      cascaded: { children: 2, relations: 0, deltas: 0 },
    });

    const trash = await app.request("/api/v1/trash", { headers: HOST_HEADERS });
    const nodes = (await trash.json()).data.nodes;
    expect(nodes.map((n: { id: string }) => n.id).sort()).toEqual([vol.id, ch.id, sc.id].sort());
    expect(nodes[0].deletedAt).toBeTruthy();
  });

  it("级联软删 relation/delta：delete 后计数反映实际更新行数", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;
    const project = getCurrentProject()!;
    project.db.prepare(
      "INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("rel-node", "outline_node", vol.id, "character", "char-1", "appears_in", T0, T0);
    project.db.prepare(
      "INSERT INTO delta_records (id, node_id, target_type, target_id, changes, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("delta-node", vol.id, "character", "char-1", "[]", "测试", T0, T0);

    const res = await app.request(`/api/v1/outline/${vol.id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect((await res.json()).data.cascaded).toEqual({ children: 0, relations: 1, deltas: 1 });
    const rel = project.db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get("rel-node") as { deleted_at: string | null };
    expect(rel.deleted_at).toBeTruthy();
  });

  it("级联软删命中真子树：删卷 → 卷/两章/场景的关系与 Delta 全被标软删", async () => {
    const { vol, ch, sc, ch2 } = await seedBranch(app);
    seedNodeRecords([vol, ch, sc, ch2]);

    const res = await app.request(`/api/v1/outline/${vol}`, { method: "DELETE", headers: HOST_HEADERS });
    expect((await res.json()).data.cascaded).toEqual({ children: 3, relations: 4, deltas: 4 });
    for (const flags of Object.values(softDeleteFlags([vol, ch, sc, ch2]))) {
      expect(flags.relation).toBeTruthy();
      expect(flags.delta).toBeTruthy();
    }
  });

  it("级联软删不越界：删场景 → 仅场景命中，祖先（卷/章）与兄弟章不受影响", async () => {
    const { vol, ch, sc, ch2 } = await seedBranch(app);
    seedNodeRecords([vol, ch, sc, ch2]);

    await app.request(`/api/v1/outline/${sc}`, { method: "DELETE", headers: HOST_HEADERS });
    const flags = softDeleteFlags([vol, ch, sc, ch2]);
    expect(flags[sc]).toEqual({ relation: expect.any(String), delta: expect.any(String) });
    expect(flags[ch]).toEqual({ relation: null, delta: null });
    expect(flags[vol]).toEqual({ relation: null, delta: null });
    expect(flags[ch2]).toEqual({ relation: null, delta: null });
  });

  it("restore 与 delete 对称：还原卷 → 子树全部关系/Delta 还原；还原场景 → 只还原自己的", async () => {
    const { vol, ch, sc, ch2 } = await seedBranch(app);
    seedNodeRecords([vol, ch, sc, ch2]);

    await app.request(`/api/v1/outline/${sc}`, { method: "DELETE", headers: HOST_HEADERS });
    const scRestore = await app.request(`/api/v1/trash/outline/${sc}/restore`, { method: "POST", headers: HOST_HEADERS });
    expect((await scRestore.json()).data).toMatchObject({ restoredRelations: 1, restoredDeltas: 1 });
    expect(softDeleteFlags([sc])[sc]).toEqual({ relation: null, delta: null });

    await app.request(`/api/v1/outline/${vol}`, { method: "DELETE", headers: HOST_HEADERS });
    const volRestore = await app.request(`/api/v1/trash/outline/${vol}/restore`, { method: "POST", headers: HOST_HEADERS });
    expect((await volRestore.json()).data).toMatchObject({ restoredRelations: 4, restoredDeltas: 4 });
    for (const flags of Object.values(softDeleteFlags([vol, ch, sc, ch2]))) {
      expect(flags).toEqual({ relation: null, delta: null });
    }
  });

  it("restore：级联还原子树 + 关联关系与 Delta；祖先软删 → 409 OUTLINE_ANCESTOR_DELETED", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;
    const ch = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "章", parent_id: vol.id }))).json()).data;
    await app.request(`/api/v1/outline/${vol.id}`, { method: "DELETE", headers: HOST_HEADERS });

    const early = await app.request(`/api/v1/trash/outline/${ch.id}/restore`, { method: "POST", headers: HOST_HEADERS });
    expect(early.status).toBe(409);
    expect((await early.json()).error.code).toBe("OUTLINE_ANCESTOR_DELETED");

    const restoreRes = await app.request(`/api/v1/trash/outline/${vol.id}/restore`, { method: "POST", headers: HOST_HEADERS });
    expect(restoreRes.status).toBe(200);
    expect((await restoreRes.json()).data).toEqual({
      restored: true, restoredChildren: 1, restoredRelations: 0, restoredDeltas: 0,
    });
    const tree = (await (await app.request("/api/v1/outline", { headers: HOST_HEADERS })).json()).data;
    expect(tree.children).toHaveLength(1);
  });

  it("purge：未软删节点 → 400 拦截（回收站语义）；软删后 purge → 物理清除 + 回收站空", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;

    const bad = await app.request(`/api/v1/trash/outline/${vol.id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("VALIDATION_ERROR");

    await app.request(`/api/v1/outline/${vol.id}`, { method: "DELETE", headers: HOST_HEADERS });
    const purgeRes = await app.request(`/api/v1/trash/outline/${vol.id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(purgeRes.status).toBe(200);
    expect((await purgeRes.json()).data).toEqual({ purged: true });

    const trash = await app.request("/api/v1/trash", { headers: HOST_HEADERS });
    expect((await trash.json()).data.nodes).toEqual([]);
    const tree = (await (await app.request("/api/v1/outline", { headers: HOST_HEADERS })).json()).data;
    expect(tree.children).toEqual([]);
  });

  it("批注随章走：软删后列表为空但行保留，purge 后零残留（docs/design/95-annotations.md §6）", async () => {
    await openProject();
    const project = getCurrentProject()!;
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;
    const ch = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "章", parent_id: vol.id }))).json()).data;
    const row = insertAnnotation(project.db, { chapterId: ch.id, quote: "原句在这里", body: "意见", now: "2026-12-01T10:00:00Z" });

    await app.request(`/api/v1/outline/${ch.id}`, { method: "DELETE", headers: HOST_HEADERS });
    const listAfterSoftDelete = await app.request(`/api/v1/annotation?chapter_id=${ch.id}`, { headers: HOST_HEADERS });
    expect(listAfterSoftDelete.status).toBe(200);
    expect((await listAfterSoftDelete.json()).data.items).toEqual([]);
    expect(listAnnotationsByChapter(project.db, ch.id)).toHaveLength(1);

    await app.request(`/api/v1/trash/outline/${ch.id}/restore`, { method: "POST", headers: HOST_HEADERS });
    const listAfterRestore = await app.request(`/api/v1/annotation?chapter_id=${ch.id}`, { headers: HOST_HEADERS });
    expect((await listAfterRestore.json()).data.items.map((item: { id: string }) => item.id)).toEqual([row.id]);

    await app.request(`/api/v1/outline/${ch.id}`, { method: "DELETE", headers: HOST_HEADERS });
    const purge = await app.request(`/api/v1/trash/outline/${ch.id}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(purge.status).toBe(200);
    expect(listAnnotationsByChapter(project.db, ch.id)).toEqual([]);
  });

  it.each([
    { name: "purge 不存在的节点 → 404", method: "DELETE", path: "/api/v1/trash/outline/sc-999", body: undefined, status: 404, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await openProject();
    await expectHttpError(app, row);
  });
});

describe("节点 data", () => {
  async function seedWithSceneData(
    app: Hono,
  ): Promise<{ vol: string; ch: string; sc: string }> {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", {
      method: "POST", headers: HOST_HEADERS,
      body: JSON.stringify({ type: "volume", title: "第一卷", parent_id: "root", data: { climax_scene: "sc-12", inciting_scene: "sc-3" } }),
    })).json()).data;
    const ch = (await (await app.request("/api/v1/outline", {
      method: "POST", headers: HOST_HEADERS,
      body: JSON.stringify({ type: "chapter", title: "第一章", parent_id: vol.id, data: { reversal: "张三决定叛出师门", climax_scene: "sc-5" } }),
    })).json()).data;
    const sc = (await (await app.request("/api/v1/outline", {
      method: "POST", headers: HOST_HEADERS,
      body: JSON.stringify({
        type: "scene", title: "灵根测试失败", parent_id: ch.id,
        data: { goal: "确认灵根品质", conflict_levels: ["inner", "personal"], value_from: "希望", value_to: "绝望" },
      }),
    })).json()).data;
    return { vol: vol.id, ch: ch.id, sc: sc.id };
  }

  it("POST 带 data 成功 201；GET 整树原样返回 data（透传）", async () => {
    const { vol, ch, sc } = await seedWithSceneData(app);
    expect(vol).toMatch(/^vol-/);
    expect(ch).toMatch(/^ch-/);
    expect(sc).toMatch(/^sc-/);

    const res = await app.request("/api/v1/outline", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = await res.json();
    const tree = body.data;
    expect(tree.children[0].data).toEqual({ climax_scene: "sc-12", inciting_scene: "sc-3" });
    expect(tree.children[0].children[0].data).toEqual({ reversal: "张三决定叛出师门", climax_scene: "sc-5" });
    expect(tree.children[0].children[0].children[0].data).toEqual({
      goal: "确认灵根品质",
      conflict_levels: ["inner", "personal"],
      value_from: "希望",
      value_to: "绝望",
    });
  });

  it("POST data 非法 → 400 VALIDATION_ERROR（scene conflict_levels 非法枚举；volume 引用字段非字符串）", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;

    const badScene = await app.request("/api/v1/outline", {
      method: "POST", headers: HOST_HEADERS,
      body: JSON.stringify({ type: "scene", title: "x", parent_id: vol.id, data: { conflict_levels: ["social"] } }),
    });
    expect(badScene.status).toBe(400);
    expect((await badScene.json()).error.code).toBe("VALIDATION_ERROR");

    const badVol = await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷2", parent_id: "root", data: { inciting_scene: 42 } }));
    expect(badVol.status).toBe(400);
    expect((await badVol.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("PUT data 部分合并成功：GET 验证未传字段保留；data 变更刷新 updatedAt", async () => {
    const { vol } = await seedWithSceneData(app);

    const res = await app.request(`/api/v1/outline/${vol}`, apiRequest("PUT", { data: { climax_scene: "sc-99" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ updated: true });

    const tree = (await (await app.request("/api/v1/outline", { headers: HOST_HEADERS })).json()).data;
    expect(tree.children[0].data).toEqual({ climax_scene: "sc-99", inciting_scene: "sc-3" });
    await app.request(`/api/v1/outline/${vol}`, apiRequest("PUT", { title: "新名" }));
    const after = (await (await app.request("/api/v1/outline", { headers: HOST_HEADERS })).json()).data;
    expect(after.children[0].data).toEqual({ climax_scene: "sc-99", inciting_scene: "sc-3" });
    expect(after.children[0].title).toBe("新名");
  });

  it("PUT { data: {} } 空对象 → 200：有 data 节点原字段保留（no-op）；原无 data 节点 GET 返回 data: {}（与 updateEntity 浅合并语义一致，有意为之）", async () => {
    const { vol } = await seedWithSceneData(app);

    const res = await app.request(`/api/v1/outline/${vol}`, apiRequest("PUT", { data: {} }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ updated: true });

    const ch = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "新章", parent_id: vol }))).json()).data;
    const res2 = await app.request(`/api/v1/outline/${ch.id}`, apiRequest("PUT", { data: {} }));
    expect(res2.status).toBe(200);

    const tree = (await (await app.request("/api/v1/outline", { headers: HOST_HEADERS })).json()).data;
    expect(tree.children[0].data).toEqual({ climax_scene: "sc-12", inciting_scene: "sc-3" });
    expect(tree.children[0].children[1].data).toEqual({});
  });

  it("GET 无 data 节点响应不含 data 键（省略而非输出 null/undefined）", async () => {
    await openProject();
    await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }));

    const res = await app.request("/api/v1/outline", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect("data" in body.data.children[0]).toBe(false);
  });

  it("PUT data 非法 → 400 VALIDATION_ERROR（按节点实际层级校验）；节点不存在 + data → 404", async () => {
    await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;

    const bad2 = await app.request(`/api/v1/outline/${vol.id}`, apiRequest("PUT", { data: { inciting_scene: 42 } }));
    expect(bad2.status).toBe(400);
    expect((await bad2.json()).error.code).toBe("VALIDATION_ERROR");

    const nf = await app.request("/api/v1/outline/sc-999", apiRequest("PUT", { data: { goal: "x" } }));
    expect(nf.status).toBe(404);
    expect((await nf.json()).error.code).toBe("OUTLINE_NODE_NOT_FOUND");
  });
});

describe("跨存储写序", () => {
  function blockOutlineWrite(dir: string): void {
    mkdirSync(join(dir, ".outline.json.tmp"));
  }

  async function seedVolWithRelation(app: Hono, relId: string): Promise<{ volId: string; dir: string }> {
    const dir = await openProject();
    const vol = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "volume", title: "卷", parent_id: "root" }))).json()).data;
    const project = getCurrentProject()!;
    project.db.prepare(
      "INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(relId, "outline_node", vol.id, "character", "char-1", "appears_in", T0, T0);
    return { volId: vol.id, dir };
  }

  it("DELETE：JSON 写失败时 DB 级联已先行（不残留指向软删节点的幽灵关系）", async () => {
    const { volId, dir } = await seedVolWithRelation(app, "rel-w1");
    blockOutlineWrite(dir);

    const res = await app.request(`/api/v1/outline/${volId}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(res.status).toBe(500);

    const rel = getCurrentProject()!.db
      .prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get("rel-w1") as { deleted_at: string | null };
    expect(rel.deleted_at).toBeTruthy();
  });

  it("restore：JSON 写失败时 DB 已先行级联还原（且祖先校验 409 无副作用）", async () => {
    const { volId, dir } = await seedVolWithRelation(app, "rel-w2");
    await app.request(`/api/v1/outline/${volId}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(
      (getCurrentProject()!.db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get("rel-w2") as { deleted_at: string | null }).deleted_at,
    ).toBeTruthy();

    const ch = (await (await app.request("/api/v1/outline", apiRequest("POST", { type: "chapter", title: "章", parent_id: volId }))).json()).data;
    await app.request(`/api/v1/outline/${volId}`, { method: "DELETE", headers: HOST_HEADERS });
    const early = await app.request(`/api/v1/trash/outline/${ch.id}/restore`, { method: "POST", headers: HOST_HEADERS });
    expect(early.status).toBe(409);
    expect(
      (getCurrentProject()!.db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get("rel-w2") as { deleted_at: string | null }).deleted_at,
    ).toBeTruthy();

    blockOutlineWrite(dir);
    const res = await app.request(`/api/v1/trash/outline/${volId}/restore`, { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(500);
    const rel = getCurrentProject()!.db
      .prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get("rel-w2") as { deleted_at: string | null };
    expect(rel.deleted_at).toBeNull();
  });

  it("purge：JSON 写失败时 DB 已先行物理清除", async () => {
    const { volId, dir } = await seedVolWithRelation(app, "rel-w3");
    await app.request(`/api/v1/outline/${volId}`, { method: "DELETE", headers: HOST_HEADERS });

    blockOutlineWrite(dir);
    const res = await app.request(`/api/v1/trash/outline/${volId}`, { method: "DELETE", headers: HOST_HEADERS });
    expect(res.status).toBe(500);
    const rel = getCurrentProject()!.db.prepare("SELECT id FROM relation_records WHERE id = ?").get("rel-w3");
    expect(rel).toBeUndefined();
  });
});
