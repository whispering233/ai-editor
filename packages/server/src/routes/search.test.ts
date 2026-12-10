// 检索端点测试（GET /api/v1/search）
// 覆盖：q 校验（空 / 纯空白 / 超长）、limit 越界、无项目 409、正文命中（字段 + 软删章排除）、
// 实体跨类型命中（分档 / 大小写 / 软删排除 / limit 截断 + total/truncated）。
// 练习工作区 400 的整组守卫在 kind-guard.test.ts（挂载表探针）。
import { describe, expect, it } from "vitest";
import type { Hono } from "hono";
import {
  SCHEMA_VERSION,
  createEntity,
  softDeleteEntity,
  upsertDocument,
  writeOutlineFile,
} from "@whispering233/ai-editor-db";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { getCurrentProject } from "../project-context.js";
import { createTestApp, createTestBook, HOST_HEADERS, projectCycle } from "../test-support/index.js";
import { expectHttpError, type HttpErrorCase } from "../test-support/http-error-table.js";
import { searchRoutes } from "./search.js";

const T1 = "2026-11-01T10:00:00Z";

const cycle = projectCycle();
const app = createTestApp({ path: "/api/v1/search", routes: searchRoutes });

function openProject(): void {
  cycle.open(createTestBook());
}

/** 一根两章（ch-2 软删）——软删章即使有正文也不得出现在正文组 */
function writeOutline(): void {
  const tree: OutlineFileTree = {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      { id: "ch-1", type: "chapter", title: "初入宗门", updated_at: T1 },
      { id: "ch-2", type: "chapter", title: "旧稿", updated_at: T1, deleted: true },
    ],
  };
  writeOutlineFile(getCurrentProject()!.root, tree);
}

function writeChapterText(chapterId: string, text: string): void {
  upsertDocument(getCurrentProject()!.db, {
    ownerKind: "chapter",
    ownerId: chapterId,
    content: JSON.stringify([{ id: "b1", type: "paragraph", content: text }]),
    contentText: text,
    now: T1,
  });
}

async function get(app: Hono, query: string): Promise<Response> {
  return app.request(`/api/v1/search?${query}`, { headers: HOST_HEADERS });
}

describe("GET /api/v1/search —— 校验与项目上下文", () => {
  it.each([
    { name: "无项目 → 409 NO_PROJECT_OPEN", method: "GET", path: "/api/v1/search", body: undefined, status: 409, code: "NO_PROJECT_OPEN", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, { ...row, path: `${row.path}?q=x` });
  });

  it.each([
    { name: "空 q → 400 VALIDATION_ERROR（不列出全部）", method: "GET", path: "/api/v1/search?q=", body: undefined, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
    { name: "纯空白 q → 400 VALIDATION_ERROR（不列出全部）", method: "GET", path: "/api/v1/search?q=%20%20", body: undefined, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
    { name: "q 超过 100 字符 → 400", method: "GET", path: `/api/v1/search?q=${"a".repeat(101)}`, body: undefined, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    openProject();
    await expectHttpError(app, row);
  });

  it("limit 越界（0 / 21）→ 400；缺省 limit 不影响 200", async () => {
    openProject();
    expect((await get(app, "q=x&limit=0")).status).toBe(400);
    expect((await get(app, "q=x&limit=21")).status).toBe(400);
    expect((await get(app, "q=x")).status).toBe(200);
  });
});

describe("GET /api/v1/search —— 正文组", () => {
  it("命中已写正文的章：chapterId / title / chapterNumber / snippet 齐备；软删章不出现", async () => {
    openProject();
    writeOutline();
    writeChapterText("ch-1", "林轩推开门，看见院中落雪。");
    writeChapterText("ch-2", "林轩在旧稿里。");

    const res = await get(app, `q=${encodeURIComponent("林轩")}`);
    expect(res.status).toBe(200);
    const data = ((await res.json()) as { data: { chapters: { items: Array<Record<string, unknown>>; total: number; truncated: boolean } } }).data;
    expect(data.chapters.total).toBe(1);
    expect(data.chapters.truncated).toBe(false);
    expect(data.chapters.items).toEqual([
      { chapterId: "ch-1", title: "初入宗门", chapterNumber: 1, snippet: expect.stringContaining("林轩") },
    ]);
  });

  it("未命中 → 两组都是空数组、total 0", async () => {
    openProject();
    writeOutline();
    writeChapterText("ch-1", "别的句子");
    const res = await get(app, `q=${encodeURIComponent("不存在的词")}`);
    const data = ((await res.json()) as { data: { chapters: { items: unknown[]; total: number }; entities: { items: unknown[]; total: number } } }).data;
    expect(data.chapters).toEqual({ items: [], total: 0, truncated: false });
    expect(data.entities).toEqual({ items: [], total: 0, truncated: false });
  });
});

describe("GET /api/v1/search —— 实体组", () => {
  it("跨类型命中；分档 = 精确 > 前缀 > 包含（大小写不敏感）；软删不出现", async () => {
    openProject();
    writeOutline();
    const db = getCurrentProject()!.db;
    createEntity(db, { type: "character", name: "ALICE" });
    createEntity(db, { type: "setting", name: "alice2" });
    createEntity(db, { type: "location", name: "xALICE" });
    const gone = createEntity(db, { type: "character", name: "ALICE-deleted" });
    softDeleteEntity(db, gone.id, T1);

    const res = await get(app, "q=alice");
    const data = ((await res.json()) as {
      data: { entities: { items: Array<{ type: string; name: string }>; total: number; truncated: boolean } };
    }).data;
    expect(data.entities.items.map((item) => item.name)).toEqual(["ALICE", "alice2", "xALICE"]);
    expect(data.entities.items.map((item) => item.type)).toEqual(["character", "setting", "location"]);
    expect(data.entities.total).toBe(3);
    expect(data.entities.truncated).toBe(false);
  });

  it("limit 是每组上限：items 截断、total 仍报全量、truncated=true", async () => {
    openProject();
    writeOutline();
    const db = getCurrentProject()!.db;
    createEntity(db, { type: "character", name: "林轩" });
    createEntity(db, { type: "setting", name: "林轩子" });
    createEntity(db, { type: "location", name: "慕林轩" });

    const res = await get(app, `q=${encodeURIComponent("林轩")}&limit=2`);
    const data = ((await res.json()) as { data: { entities: { items: unknown[]; total: number; truncated: boolean } } }).data;
    expect(data.entities.items).toHaveLength(2);
    expect(data.entities.total).toBe(3);
    expect(data.entities.truncated).toBe(true);
  });
});
