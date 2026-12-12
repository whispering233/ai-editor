import { describe, expect, it } from "vitest";

import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { writeOutlineFile, writeProjectFile } from "@whispering233/ai-editor-db";
import { buildChapterIndex } from "./utils.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-chapter-index-");

const T0 = "2026-08-01T10:00:00Z";

function seedOutlineTree(options: { deletedChapterIds?: readonly string[] } = {}): OutlineFileTree {
  const deleted = new Set(options.deletedChapterIds ?? []);
  const chapter = (id: string, title: string, scenes: readonly string[]) => ({
    id,
    type: "chapter" as const,
    title,
    updated_at: T0,
    ...(deleted.has(id) ? { deleted: true } : {}),
    children: scenes.map((sceneId) => ({
      id: sceneId,
      type: "scene" as const,
      title: `场景${sceneId}`,
      updated_at: T0,
      ...(deleted.has(id) ? { deleted: true } : {}),
    })),
  });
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
        children: [chapter("ch-1", "第一章", ["sc-1", "sc-2"]), chapter("ch-2", "第二章", ["sc-3", "sc-4"]), chapter("ch-3", "第三章", ["sc-5", "sc-6"])],
      },
    ],
  };
}

function seedBase(currentPosition: string | null = null, deletedChapterIds: readonly string[] = []): void {
  writeOutlineFile(temp.dir, seedOutlineTree({ deletedChapterIds }));
  writeProjectFile(temp.dir, {
    id: "proj-test",
    name: "测试书",
    language: "zh",
    schema_version: 1,
    current_position: currentPosition,
    created_at: T0,
    updated_at: T0,
  });
}

function makeCtx(): ToolContext {
  return { db: temp.db, outlineDir: temp.dir, projectId: "proj-test" };
}

describe("ChapterIndex 软删可见性（卡片 2.7）", () => {
  it("末章软删 → currentChapter 取最后一个**可见**章的章号（不再虚报进度一章）", () => {
    seedBase(null, ["ch-3"]);
    const index = buildChapterIndex(makeCtx());
    expect(index.currentChapter).toBe(2);
    expect(index.chapterOf("ch-3")).toBeNull();
    expect(index.chapterOf("sc-5")).toBeNull();
    expect(index.chapterOf("ch-2")).toBe(2);
  });

  it("中间章软删 → 编号保留空洞不重排（ch-2 软删后 ch-3 仍是第 3 章）", () => {
    seedBase(null, ["ch-2"]);
    const index = buildChapterIndex(makeCtx());
    expect(index.chapterOf("ch-2")).toBeNull();
    expect(index.chapterOf("ch-3")).toBe(3);
    expect(index.currentChapter).toBe(3);
  });

  it("最后可见章在中间、尾部多章软删 → 取最末可见章", () => {
    seedBase(null, ["ch-2", "ch-3"]);
    const index = buildChapterIndex(makeCtx());
    expect(index.currentChapter).toBe(1);
  });

  it("全部章软删 → currentChapter = null", () => {
    seedBase(null, ["ch-1", "ch-2", "ch-3"]);
    const index = buildChapterIndex(makeCtx());
    expect(index.currentChapter).toBeNull();
  });

  it("大纲无章（只有卷）→ currentChapter = null", () => {
    writeOutlineFile(temp.dir, {
      id: "root",
      type: "root",
      schema_version: 1,
      children: [{ id: "vol-1", type: "volume", title: "空卷", updated_at: T0, children: [] }],
    });
    writeProjectFile(temp.dir, {
      id: "proj-test",
      name: "测试书",
      language: "zh",
        schema_version: 1,
      current_position: null,
      created_at: T0,
      updated_at: T0,
    });
    const index = buildChapterIndex(makeCtx());
    expect(index.currentChapter).toBeNull();
  });

  it("current_position 指向可见章 → 优先取该章（不被末章覆盖）", () => {
    seedBase("ch-1");
    expect(buildChapterIndex(makeCtx()).currentChapter).toBe(1);
  });

  it("current_position 指向场景 → 取所属章（既有语义不变）", () => {
    seedBase("sc-3");
    expect(buildChapterIndex(makeCtx()).currentChapter).toBe(2);
  });

  it("current_position 指向软删章 → 退化到最后一个可见章", () => {
    seedBase("ch-3", ["ch-3"]);
    expect(buildChapterIndex(makeCtx()).currentChapter).toBe(2);
  });

  it("current_position 指向不存在节点 → 退化到最后一个可见章", () => {
    seedBase("ch-99");
    expect(buildChapterIndex(makeCtx()).currentChapter).toBe(3);
  });
});
