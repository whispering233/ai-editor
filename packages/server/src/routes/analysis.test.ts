// 小说分析端点测试（GET /api/v1/analysis/text）
// 覆盖：空书（0 / 空数组，仍是 200）、可见章 ∩ 正文（软删章不计）、实体词典（name + 假名整词）、
// 主题词豁免门槛、无项目 409。练习工作区 400 的整组守卫在 kind-guard.test.ts。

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
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  rmSync(tmpRoot, { recursive: true, force: true });
});

describe("GET /api/v1/analysis/text", () => {
  it("空书：chapters 0 / chars 0 / words [] / 两组关键词 []（仍是 200）", async () => {
    const app = buildApp();
    openProject();
    const res = await app.request("/api/v1/analysis/text", { headers: HOST_HEADERS });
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

    const res = await app.request("/api/v1/analysis/text", { headers: HOST_HEADERS });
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

  it("无当前项目 → 409 NO_PROJECT_OPEN", async () => {
    const app = buildApp();
    const res = await app.request("/api/v1/analysis/text", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
  });
});
