// 小说分析端点测试（POST /api/v1/analysis/text）
// 覆盖：空 body ≡ 缺省、空书（0 / 空数组，仍是 200）、可见章 ∩ 正文（软删章不计）、
// 实体词典（name + 假名整词）、主题词豁免门槛、自定义两表（停用 / 保留，保留词赢）、
// `entity_exempt` 关、关键词门槛可调、非法参数 400、无项目 409。
// 练习工作区 400 的整组守卫在 kind-guard.test.ts。

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { SCHEMA_VERSION, createEntity, upsertDocument, writeOutlineFile } from "@whispering233/ai-editor-db";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { errorHandler } from "../middleware/error.js";
import { closeProject, getCurrentProject, initProject, setCurrentProject } from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { analysisRoutes } from "./analysis.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };
const T1 = "2026-11-01T10:00:00Z";

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "analysis-"));
  tmpDirs.push(dir);
  return dir;
}

function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/analysis", analysisRoutes);
  return app;
}

function openProject(): void {
  setCurrentProject(initProject(makeTmpDir()));
}

/** 写大纲树：只有章节点（根级直挂），`deleted` 标记软删 */
function writeChapters(chapters: Array<{ id: string; deleted?: boolean }>): void {
  const tree: OutlineFileTree = {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: chapters.map((chapter) => ({
      id: chapter.id,
      type: "chapter" as const,
      title: chapter.id,
      updated_at: T1,
      deleted: chapter.deleted === true ? true : undefined,
    })),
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

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-analysis-"));
  setCurrentProject(null);
});

afterEach(() => {
  const current = getCurrentProject();
  if (current !== null) {
    closeProject(current);
    setCurrentProject(null);
  }
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("POST /api/v1/analysis/text", () => {
  it("空 body ≡ 缺省：与显式缺省参数、与 `{}` 逐字段相等", async () => {
    const app = buildApp();
    openProject();
    const db = getCurrentProject()!.db;
    writeChapters([{ id: "ch-1" }, { id: "ch-2" }]);
    writeChapterText("ch-1", "残卷残卷残卷");
    writeChapterText("ch-2", "残卷");

    const noBody = await app.request("/api/v1/analysis/text", { method: "POST", headers: HOST_HEADERS });
    const emptyObject = await app.request("/api/v1/analysis/text", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: "{}",
    });
    const explicit = await app.request("/api/v1/analysis/text", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ keywords: {}, entity_exempt: true, stopwords: [], keep_words: [] }),
    });
    expect(noBody.status).toBe(200);
    const expected = (await noBody.json()).data;
    expect((await emptyObject.json()).data).toEqual(expected);
    expect((await explicit.json()).data).toEqual(expected);
    void db;
  });

  it("空书：chapters 0 / chars 0 / words [] / 两组关键词 []（仍是 200）", async () => {
    const app = buildApp();
    openProject();
    const res = await app.request("/api/v1/analysis/text", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      summary: { chapters: 0, chars: 0 },
      words: [],
      keywords: { entities: [], plain: [] },
    });
  });

  it("可见章 ∩ 正文：软删章的正文不计入 chapters / chars / words", async () => {
    const app = buildApp();
    openProject();
    const db = getCurrentProject()!.db;
    createEntity(db, { type: "character", name: "沈停云" });
    createEntity(db, { type: "character", name: "顾明", data: { alias: "小明" } });
    writeChapters([{ id: "ch-1" }, { id: "ch-2" }, { id: "ch-3", deleted: true }]);
    writeChapterText("ch-1", "沈停云顾明");
    writeChapterText("ch-2", "沈停云");
    writeChapterText("ch-3", "小明小明小明"); // 软删章：不进任何统计

    const res = await app.request("/api/v1/analysis/text", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    expect(body.summary).toEqual({ chapters: 2, chars: "沈停云顾明".length + "沈停云".length });
    expect(body.words).toEqual([
      { word: "沈停云", count: 2, chapters: 2, kind: "entity" },
      { word: "顾明", count: 1, chapters: 1, kind: "entity" },
    ]);
    // 假名也整词命中，但只出现在软删章 → 不出现在结果里
    expect(body.words.some((word: { word: string }) => word.word === "小明")).toBe(false);
    // 实体词豁免主题词门槛（顾明只出现 1 次也上榜）
    expect(body.keywords.entities.map((word: { word: string }) => word.word)).toEqual(["沈停云", "顾明"]);
    expect(body.keywords.plain).toEqual([]);
  });

  it("自定义停用词杀掉实体词（显式名单压过实体豁免）", async () => {
    const app = buildApp();
    openProject();
    const db = getCurrentProject()!.db;
    createEntity(db, { type: "character", name: "沈停云" });
    writeChapters([{ id: "ch-1" }]);
    writeChapterText("ch-1", "沈停云沈停云");

    const res = await app.request("/api/v1/analysis/text", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ stopwords: ["沈停云"] }),
    });
    const body = (await res.json()).data;
    expect(body.words).toEqual([]);
    expect(body.keywords.entities).toEqual([]);
  });

  it("自定义两表同词冲突时保留词赢（内置白名单词可被停用、也可被救回）", async () => {
    const app = buildApp();
    openProject();
    writeChapters([{ id: "ch-1" }]);
    writeChapterText("ch-1", "了解了情况");

    const dropped = await app.request("/api/v1/analysis/text", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ stopwords: ["了解"] }),
    });
    expect((await dropped.json()).data.words.map((word: { word: string }) => word.word)).not.toContain("了解");

    const kept = await app.request("/api/v1/analysis/text", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ stopwords: ["了解"], keep_words: ["了解"] }),
    });
    expect((await kept.json()).data.words.map((word: { word: string }) => word.word)).toContain("了解");
  });

  it("entity_exempt 关：实体仍标 kind=entity，但门槛不再豁免（从主题榜消失）", async () => {
    const app = buildApp();
    openProject();
    const db = getCurrentProject()!.db;
    createEntity(db, { type: "character", name: "顾明" });
    writeChapters([{ id: "ch-1" }, { id: "ch-2" }, { id: "ch-3" }]);
    writeChapterText("ch-1", "顾明");
    writeChapterText("ch-2", "残卷");
    writeChapterText("ch-3", "残卷");

    const on = await app.request("/api/v1/analysis/text", { method: "POST", headers: HOST_HEADERS });
    const onBody = (await on.json()).data;
    expect(onBody.words).toContainEqual({ word: "顾明", count: 1, chapters: 1, kind: "entity" });
    expect(onBody.keywords.entities.map((word: { word: string }) => word.word)).toEqual(["顾明"]);

    const off = await app.request("/api/v1/analysis/text", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ entity_exempt: false, keywords: { min_doc_freq: 3 } }),
    });
    const offBody = (await off.json()).data;
    expect(offBody.words).toContainEqual({ word: "顾明", count: 1, chapters: 1, kind: "entity" }); // 词典命中不变
    expect(offBody.keywords.entities).toEqual([]); // 门槛不再豁免
  });

  it("关键词门槛可调：min_doc_freq 抬高后普通词榜变短", async () => {
    const app = buildApp();
    openProject();
    writeChapters([{ id: "ch-1" }, { id: "ch-2" }, { id: "ch-3" }]);
    writeChapterText("ch-1", "残卷残卷残卷残卷残卷残卷残卷残卷");
    writeChapterText("ch-2", "残卷残卷残卷残卷残卷残卷残卷残卷");
    writeChapterText("ch-3", "残卷残卷残卷残卷残卷残卷残卷残卷");

    const base = await app.request("/api/v1/analysis/text", { method: "POST", headers: HOST_HEADERS });
    expect((await base.json()).data.keywords.plain.map((word: { word: string }) => word.word)).toEqual(["残卷"]);

    const strict = await app.request("/api/v1/analysis/text", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ keywords: { min_doc_freq: 4 } }), // 4 > 章数 3 → min(3, …) = 3，仍上榜
    });
    expect((await strict.json()).data.keywords.plain.map((word: { word: string }) => word.word)).toEqual(["残卷"]);

    const strictCount = await app.request("/api/v1/analysis/text", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ keywords: { min_count: 100 } }),
    });
    expect((await strictCount.json()).data.keywords.plain).toEqual([]);
  });

  it("非法参数 → 400 VALIDATION_ERROR（越界 / 多余键 / 旧 camelCase 键名）", async () => {
    const app = buildApp();
    openProject();
    const bodies = [
      { keywords: { min_doc_freq: 0 } },
      { keywords: { min_doc_ratio: 0.9 } },
      { keywords: { min_count: 1.5 } },
      { entity_exempt: "yes" },
      { stopwords: ["x".repeat(21)] },
      { stopwords: Array.from({ length: 201 }, (_, index) => `w${index}`) },
      { unknown_key: 1 },
      { entityExempt: false }, // 旧 camelCase
    ];
    for (const body of bodies) {
      const res = await app.request("/api/v1/analysis/text", {
        method: "POST",
        headers: { ...HOST_HEADERS, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("无当前项目 → 409 NO_PROJECT_OPEN", async () => {
    const app = buildApp();
    const res = await app.request("/api/v1/analysis/text", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
  });
});
