// 段落批注端点测试（2026-12）：GET/PATCH/DELETE /api/v1/annotation
// 覆盖：GET 排序（open 升序 → 其余 updated_at 降序 → id 码元升序）+ 计数、章不存在 404、
// 卷 / 场 400、章软删 ⇒ 空列表；PATCH 三态互切 + 同值幂等推进 updated_at + 章不可见 404；
// DELETE 物理删 + 二次删 404。练习工作区整组 400 由 kind-guard.test.ts 覆盖。
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  SCHEMA_VERSION,
  insertAnnotation,
  listAnnotationsByChapter,
  writeOutlineFile,
} from "@whispering233/ai-editor-db";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { errorHandler } from "../middleware/error.js";
import { closeProject, getCurrentProject, initProject, setCurrentProject } from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { annotationRoutes } from "./annotation.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };
const T0 = "2026-12-01T10:00:00Z";

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "annotation-"));
  tmpDirs.push(dir);
  return dir;
}

function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/annotation", annotationRoutes);
  return app;
}

function outline(chapterDeleted = false): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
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
            ...(chapterDeleted ? { deleted: true } : {}),
            children: [
              { id: "sc-1", type: "scene", title: "第一场", updated_at: T0, content_text: "正文" },
            ],
          },
        ],
      },
    ],
  };
}

function openProject(chapterDeleted = false): void {
  const project = initProject(makeTmpDir());
  writeOutlineFile(project.root, outline(chapterDeleted));
  setCurrentProject(project);
}

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-annotation-"));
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

describe("GET /api/v1/annotation", () => {
  it("按章返回全部批注：open 优先（created_at 升序）→ 其余 updated_at 降序 → id 码元升序", async () => {
    openProject();
    const db = getCurrentProject()!.db;
    // created_at 乱序写入：open 组按 created_at 升序 ⇒ a < b
    const a = insertAnnotation(db, {
      chapterId: "ch-1",
      quote: "甲",
      body: "1",
      kind: "dialogue",
      now: "2026-12-01T10:00:02Z",
    });
    const b = insertAnnotation(db, { chapterId: "ch-1", quote: "乙", body: "2", now: "2026-12-01T10:00:01Z" });
    const c = insertAnnotation(db, { chapterId: "ch-1", quote: "丙", body: "3", now: "2026-12-01T10:00:03Z" });
    const d = insertAnnotation(db, { chapterId: "ch-1", quote: "丁", body: "4", now: "2026-12-01T10:00:04Z" });
    // c 已解决、d 已丢弃：非 open 组按 updated_at 降序 ⇒ d(05) 在 c(04) 前
    db.prepare("UPDATE annotation_records SET status = 'resolved', updated_at = ? WHERE id = ?").run(
      "2026-12-01T10:00:04Z",
      c.id,
    );
    db.prepare("UPDATE annotation_records SET status = 'dismissed', updated_at = ? WHERE id = ?").run(
      "2026-12-01T10:00:05Z",
      d.id,
    );

    const res = await buildApp().request("/api/v1/annotation?chapter_id=ch-1", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { items: { id: string; kind: string }[]; counts: Record<string, number> };
    };
    // open 组按 created_at 升序（b 01 → a 02），非 open 组按 updated_at 降序（d 05 → c 04）
    expect(body.data.items.map((item) => item.id)).toEqual([b.id, a.id, d.id, c.id]);
    // kind 原样返回：显式值保留、未传时落库缺省 general
    expect(body.data.items.find((item) => item.id === a.id)?.kind).toBe("dialogue");
    expect(body.data.items.find((item) => item.id === b.id)?.kind).toBe("general");
    expect(body.data.counts).toEqual({ open: 2, resolved: 1, dismissed: 1 });
  });

  it("同一章的同 quote 允许并存（判重是写入侧的事，读取侧不去重）", async () => {
    openProject();
    const db = getCurrentProject()!.db;
    insertAnnotation(db, { chapterId: "ch-1", quote: "同一句", body: "甲", now: T0 });
    insertAnnotation(db, { chapterId: "ch-1", quote: "同一句", body: "乙", now: T0 });

    const res = await buildApp().request("/api/v1/annotation?chapter_id=ch-1", { headers: HOST_HEADERS });
    const body = (await res.json()) as { data: { items: unknown[] } };
    expect(body.data.items).toHaveLength(2);
  });

  it("章不存在 ⇒ 404 OUTLINE_NODE_NOT_FOUND；卷 / 场 ⇒ 400 VALIDATION_ERROR", async () => {
    openProject();
    const app = buildApp();

    const missing = await app.request("/api/v1/annotation?chapter_id=ch-nope", { headers: HOST_HEADERS });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("OUTLINE_NODE_NOT_FOUND");

    for (const id of ["vol-1", "sc-1"]) {
      const res = await app.request(`/api/v1/annotation?chapter_id=${id}`, { headers: HOST_HEADERS });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("没有打开的项目 ⇒ 409 NO_PROJECT_OPEN", async () => {
    setCurrentProject(null);
    const res = await buildApp().request("/api/v1/annotation?chapter_id=ch-1", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("NO_PROJECT_OPEN");
  });

  it("缺 chapter_id ⇒ 400；章软删 ⇒ 200 + 空列表（写作页持过期 id 时降级而非报错）", async () => {
    openProject(true);
    const db = getCurrentProject()!.db;
    insertAnnotation(db, { chapterId: "ch-1", quote: "旧句", body: "历史批注", now: T0 });
    const app = buildApp();

    const noQuery = await app.request("/api/v1/annotation", { headers: HOST_HEADERS });
    expect(noQuery.status).toBe(400);

    const res = await app.request("/api/v1/annotation?chapter_id=ch-1", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: { items: unknown[] } }).data.items).toEqual([]);
  });
});

describe("PATCH /api/v1/annotation/:id", () => {
  it("三态互相切换，同值写入也推进 updated_at", async () => {
    openProject();
    const db = getCurrentProject()!.db;
    const row = insertAnnotation(db, { chapterId: "ch-1", quote: "甲", body: "问题", now: T0 });
    const app = buildApp();

    const resolved = await app.request(`/api/v1/annotation/${row.id}`, {
      method: "PATCH",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(resolved.status).toBe(200);
    const first = (await resolved.json()) as { data: { status: string; updatedAt: string } };
    expect(first.data.status).toBe("resolved");
    expect(first.data.updatedAt >= T0).toBe(true);

    // 同值幂等：仍 200，updated_at 推进
    const again = await app.request(`/api/v1/annotation/${row.id}`, {
      method: "PATCH",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(again.status).toBe(200);
    const second = (await again.json()) as { data: { updatedAt: string } };
    expect(second.data.updatedAt >= first.data.updatedAt).toBe(true);

    // 已解决 → 丢弃 → 重开（三态可互切）
    for (const status of ["dismissed", "open"]) {
      const res = await app.request(`/api/v1/annotation/${row.id}`, {
        method: "PATCH",
        headers: { ...HOST_HEADERS, "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { data: { status: string } }).data.status).toBe(status);
    }
    expect(listAnnotationsByChapter(db, "ch-1")[0]?.status).toBe("open");
  });

  it("非法状态 400；不存在 404 ANNOTATION_NOT_FOUND；章已软删 404", async () => {
    openProject();
    const db = getCurrentProject()!.db;
    const row = insertAnnotation(db, { chapterId: "ch-1", quote: "甲", body: "问题", now: T0 });
    const app = buildApp();
    const patch = (id: string, status: unknown) =>
      app.request(`/api/v1/annotation/${id}`, {
        method: "PATCH",
        headers: { ...HOST_HEADERS, "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });

    expect((await patch(row.id, "archived")).status).toBe(400);
    const missing = await patch("ann-nope", "resolved");
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("ANNOTATION_NOT_FOUND");
  });

  it("章软删后 PATCH ⇒ 404（不可见对象按不存在处理）", async () => {
    openProject();
    const db = getCurrentProject()!.db;
    const row = insertAnnotation(db, { chapterId: "ch-1", quote: "甲", body: "问题", now: T0 });
    // 章软删（同一项目内改写大纲）
    writeOutlineFile(getCurrentProject()!.root, outline(true));

    const res = await buildApp().request(`/api/v1/annotation/${row.id}`, {
      method: "PATCH",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("ANNOTATION_NOT_FOUND");
    // 行仍在表里（软删不删批注；purge 才删），且**状态一字未改**——可见性必须在写库之前判定
    const rows = listAnnotationsByChapter(db, "ch-1");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("open");
  });
});

describe("DELETE /api/v1/annotation/:id", () => {
  it("物理删：行消失、二次删 404", async () => {
    openProject();
    const db = getCurrentProject()!.db;
    const row = insertAnnotation(db, { chapterId: "ch-1", quote: "甲", body: "问题", now: T0 });
    const app = buildApp();

    const first = await app.request(`/api/v1/annotation/${row.id}`, {
      method: "DELETE",
      headers: HOST_HEADERS,
    });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { data: { deleted: boolean } }).data.deleted).toBe(true);
    expect(listAnnotationsByChapter(db, "ch-1")).toHaveLength(0);

    const second = await app.request(`/api/v1/annotation/${row.id}`, {
      method: "DELETE",
      headers: HOST_HEADERS,
    });
    expect(second.status).toBe(404);
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe("ANNOTATION_NOT_FOUND");
  });

  it("章软删后 DELETE ⇒ 404，行保留（等 purge）", async () => {
    openProject();
    const db = getCurrentProject()!.db;
    const row = insertAnnotation(db, { chapterId: "ch-1", quote: "甲", body: "问题", now: T0 });
    writeOutlineFile(getCurrentProject()!.root, outline(true));

    const res = await buildApp().request(`/api/v1/annotation/${row.id}`, {
      method: "DELETE",
      headers: HOST_HEADERS,
    });
    expect(res.status).toBe(404);
    expect(listAnnotationsByChapter(db, "ch-1")).toHaveLength(1);
  });
});
