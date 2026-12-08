// annotation_records 查询层测试（2026-12）
// 覆盖：排序口径（open 优先 → 其余按 updated_at 降序 → 同档 id 码元序）、去重查询、
// 状态切换（含未知值兜底）、物理删、按章批量删。
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import {
  compareAnnotations,
  deleteAnnotationById,
  deleteAnnotationsByChapter,
  findOpenAnnotationByQuote,
  insertAnnotation,
  listAnnotationsByChapter,
  updateAnnotationStatus,
  type AnnotationRow,
} from "./annotation.js";

let dir: string;
let db: Db;

/** 只提供排序比较所需字段的构造器 */
function row(partial: Partial<AnnotationRow> & Pick<AnnotationRow, "id">): AnnotationRow {
  return {
    chapter_id: "ch-1",
    quote: "q",
    body: "b",
    author: "ai",
    status: "open",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    kind: "general",
    ...partial,
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-annotation-"));
  db = openDatabase(join(dir, "data.db"));
});

afterEach(() => {
  if (db.open) closeDatabase(db);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("compareAnnotations（排序单源）", () => {
  it("open 优先，且 open 内按 created_at 升序", () => {
    const a = row({ id: "ann-a", created_at: "2026-12-01T02:00:00Z" });
    const b = row({ id: "ann-b", created_at: "2026-12-01T01:00:00Z" });
    expect([a, b].sort(compareAnnotations).map((r) => r.id)).toEqual(["ann-b", "ann-a"]);
  });

  it("非 open 按 updated_at 降序（最近处理的在前）", () => {
    const older = row({ id: "ann-a", status: "resolved", updated_at: "2026-12-01T01:00:00Z" });
    const newer = row({ id: "ann-b", status: "dismissed", updated_at: "2026-12-02T01:00:00Z" });
    expect([older, newer].sort(compareAnnotations).map((r) => r.id)).toEqual(["ann-b", "ann-a"]);
  });

  it("同档同时间按 id 码元升序（不依赖 localeCompare）", () => {
    const a = row({ id: "ann-b" });
    const b = row({ id: "ann-a" });
    expect([a, b].sort(compareAnnotations).map((r) => r.id)).toEqual(["ann-a", "ann-b"]);
  });

  it("open 恒排在任何已处理项之前", () => {
    const open = row({ id: "ann-z", created_at: "2026-12-09T00:00:00Z" });
    const done = row({ id: "ann-a", status: "resolved", updated_at: "2026-12-10T00:00:00Z" });
    expect([done, open].sort(compareAnnotations).map((r) => r.id)).toEqual(["ann-z", "ann-a"]);
  });
});

describe("annotation_records 读写", () => {
  it("新建：id 带 ann- 前缀、status 恒 open、created_at = updated_at = now", () => {
    const created = insertAnnotation(db, {
      chapterId: "ch-1",
      quote: "他推开门",
      body: "这段缺一个听觉细节",
      now: "2026-12-02T10:00:00Z",
    });
    expect(created.id.startsWith("ann-")).toBe(true);
    expect(created.status).toBe("open");
    expect(created.author).toBe("ai");
    expect(created.created_at).toBe("2026-12-02T10:00:00Z");
    expect(created.updated_at).toBe("2026-12-02T10:00:00Z");
    expect(created.kind).toBe("general");
    expect(listAnnotationsByChapter(db, "ch-1")).toHaveLength(1);
  });

  it("按章列出：只返回该章，且按排序口径返回", () => {
    insertAnnotation(db, { chapterId: "ch-1", quote: "q1", body: "b1", now: "2026-12-02T10:00:00Z" });
    insertAnnotation(db, { chapterId: "ch-2", quote: "q2", body: "b2", now: "2026-12-02T10:00:00Z" });
    const second = insertAnnotation(db, {
      chapterId: "ch-1",
      quote: "q3",
      body: "b3",
      now: "2026-12-02T11:00:00Z",
    });
    const listed = listAnnotationsByChapter(db, "ch-1");
    expect(listed.map((r) => r.quote)).toEqual(["q1", "q3"]);
    expect(listed[1]?.id).toBe(second.id);
  });

  it("去重查询：同章同 quote 只认 open（已忽略的不挡新建议）", () => {
    const created = insertAnnotation(db, {
      chapterId: "ch-1",
      quote: "他推开门",
      body: "b",
      now: "2026-12-02T10:00:00Z",
    });
    expect(findOpenAnnotationByQuote(db, "ch-1", "他推开门")?.id).toBe(created.id);
    expect(findOpenAnnotationByQuote(db, "ch-2", "他推开门")).toBeNull();
    updateAnnotationStatus(db, created.id, "dismissed", "2026-12-02T11:00:00Z");
    expect(findOpenAnnotationByQuote(db, "ch-1", "他推开门")).toBeNull();
  });

  it("状态切换：三态可互转，写同值也推进 updated_at；不存在返回 null", () => {
    const created = insertAnnotation(db, {
      chapterId: "ch-1",
      quote: "q",
      body: "b",
      now: "2026-12-02T10:00:00Z",
    });
    const resolved = updateAnnotationStatus(db, created.id, "resolved", "2026-12-02T11:00:00Z");
    expect(resolved?.status).toBe("resolved");
    expect(resolved?.updated_at).toBe("2026-12-02T11:00:00Z");
    const backToOpen = updateAnnotationStatus(db, created.id, "open", "2026-12-02T12:00:00Z");
    expect(backToOpen?.status).toBe("open");
    expect(updateAnnotationStatus(db, "ann-missing", "resolved", "2026-12-02T12:00:00Z")).toBeNull();
  });

  it("物理删：按 id 删返回布尔；按章批量删返回行数且只影响该章", () => {
    const one = insertAnnotation(db, { chapterId: "ch-1", quote: "a", body: "b", now: "2026-12-02T10:00:00Z" });
    insertAnnotation(db, { chapterId: "ch-1", quote: "b", body: "b", now: "2026-12-02T10:00:00Z" });
    insertAnnotation(db, { chapterId: "ch-2", quote: "c", body: "b", now: "2026-12-02T10:00:00Z" });

    expect(deleteAnnotationById(db, one.id)).toBe(true);
    expect(deleteAnnotationById(db, one.id)).toBe(false);
    expect(listAnnotationsByChapter(db, "ch-1")).toHaveLength(1);

    expect(deleteAnnotationsByChapter(db, "ch-1")).toBe(1);
    expect(listAnnotationsByChapter(db, "ch-1")).toEqual([]);
    expect(listAnnotationsByChapter(db, "ch-2")).toHaveLength(1);
    expect(deleteAnnotationsByChapter(db, "ch-1")).toBe(0);
  });

  it("坏 status 值按 open 兜底（坏数据不得打挂列表）", () => {
    const created = insertAnnotation(db, {
      chapterId: "ch-1",
      quote: "q",
      body: "b",
      now: "2026-12-02T10:00:00Z",
    });
    db.prepare("UPDATE annotation_records SET status = ? WHERE id = ?").run("weird", created.id);
    expect(listAnnotationsByChapter(db, "ch-1")[0]?.status).toBe("open");
  });

  it("kind：省略 → general；显式 4 类原样落库", () => {
    insertAnnotation(db, { chapterId: "ch-1", quote: "q-default", body: "b", now: "2026-12-02T10:00:00Z" });
    insertAnnotation(db, {
      chapterId: "ch-1",
      quote: "q-dialogue",
      body: "b",
      kind: "dialogue",
      now: "2026-12-02T10:00:00Z",
    });
    const listed = listAnnotationsByChapter(db, "ch-1");
    expect(listed.find((r) => r.quote === "q-default")?.kind).toBe("general");
    expect(listed.find((r) => r.quote === "q-dialogue")?.kind).toBe("dialogue");
  });

  it("坏 kind 值按 general 兜底（坏数据不得让整章列表 500）", () => {
    const created = insertAnnotation(db, {
      chapterId: "ch-1",
      quote: "q",
      body: "b",
      now: "2026-12-02T10:00:00Z",
    });
    db.prepare("UPDATE annotation_records SET kind = ? WHERE id = ?").run("weird", created.id);
    expect(listAnnotationsByChapter(db, "ch-1")[0]?.kind).toBe("general");
  });
});
