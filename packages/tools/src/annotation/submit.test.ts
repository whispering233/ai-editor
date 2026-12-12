import { describe, expect, it } from "vitest";
import {
  ANNOTATION_MAX_PER_SUBMISSION,
  ANNOTATION_QUOTE_MAX_CHARS,
} from "@whispering233/ai-editor-shared";
import {
  insertAnnotation,
  listAnnotationsByChapter,
  updateAnnotationStatus,
} from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import { validateToolArgs } from "../registry.js";
import { submitAnnotationsArgsSchema } from "../schemas/index.js";
import { runSubmitAnnotations } from "./submit.js";
import { tempToolFixture } from "../test-support/index.js";

const CHAPTER_TEXT = [
  "他推开门，风灌了进来。",
  "",
  "桌上的信还在原地，落款是三个月前的日期。",
].join("\n");

const temp = tempToolFixture("ai-editor-annotation-tool-");

function ctx(overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    db: temp.db,
    outlineDir: temp.dir,
    projectId: "proj-test",
    annotationReview: { chapterId: "ch-1", chapterText: CHAPTER_TEXT },
    ...overrides,
  };
}

describe("runSubmitAnnotations", () => {
  it("写入本章批注：返回 ack + details（created / skipped），库内条数一致", () => {
    const result = runSubmitAnnotations(ctx(), {
      items: [
        { kind: "structure", quote: "他推开门，风灌了进来。", body: "开门这个动作重复了，可合并" },
        { kind: "prose", quote: "落款是三个月前的日期", body: "时间点在这里埋得很好，后文要回收" },
      ],
    });

    expect(result.details.created).toHaveLength(2);
    expect(result.details.created.map((row) => row.kind)).toEqual(["structure", "prose"]);
    expect(result.details.skipped).toEqual([]);
    expect(result.ack).toContain("2");
    const rows = listAnnotationsByChapter(temp.db, "ch-1");
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.kind).sort()).toEqual(["prose", "structure"]);
    expect(rows.every((row) => row.status === "open" && row.author === "ai")).toBe(true);
  });

  it("原句不在正文里 ⇒ 抛错且零新增（挡住编造引文）", () => {
    expect(() =>
      runSubmitAnnotations(ctx(), {
        items: [
          { kind: "structure", quote: "他推开门，风灌了进来。", body: "有效的一条" },
          { kind: "structure", quote: "他推开门，雨灌了进来。", body: "改了一个字" },
        ],
      }),
    ).toThrow(/不是本章正文里的原句/);
    expect(listAnnotationsByChapter(temp.db, "ch-1")).toHaveLength(0);
  });

  it("引文跨段 ⇒ 抛错且零新增（客户端按段落渲染高亮）", () => {
    expect(() =>
      runSubmitAnnotations(ctx(), {
        items: [{ kind: "structure", quote: "风灌了进来。\n\n桌上的信还在原地", body: "跨段引用" }],
      }),
    ).toThrow(/跨段/);
    expect(listAnnotationsByChapter(temp.db, "ch-1")).toHaveLength(0);
  });

  it("段内换行不算跨段（同一段里的软换行照常可引用）", () => {
    const text = "第一行\n第二行同段";
    const result = runSubmitAnnotations(ctx({ annotationReview: { chapterId: "ch-1", chapterText: text } }), {
      items: [{ kind: "structure", quote: "第一行\n第二行", body: "段内换行" }],
    });
    expect(result.details.created).toHaveLength(1);
  });

  it("超长原句（> ANNOTATION_QUOTE_MAX_CHARS）由 schema 挡；本函数只做子串与跨段校验", () => {
    const longQuote = "甲".repeat(ANNOTATION_QUOTE_MAX_CHARS + 1);
    expect(() => runSubmitAnnotations(ctx(), { items: [{ kind: "structure", quote: longQuote, body: "太长" }] })).toThrow(
      /不是本章正文里的原句/,
    );
  });

  it("同 quote 已有 open 批注 ⇒ 跳过并计入 skipped，不报错也不重复写", () => {
    const quote = "桌上的信还在原地";
    insertAnnotation(temp.db, { chapterId: "ch-1", quote, body: "先提过一次", now: "2026-12-01T10:00:00Z" });

    const result = runSubmitAnnotations(ctx(), {
      items: [
        { kind: "structure", quote, body: "再提一次" },
        { kind: "structure", quote: "他推开门，风灌了进来。", body: "新的一条" },
      ],
    });

    expect(result.details.created).toHaveLength(1);
    expect(result.details.skipped).toEqual([quote]);
    expect(result.ack).toContain("跳过");
    expect(listAnnotationsByChapter(temp.db, "ch-1")).toHaveLength(2);
  });

  it("已处理（resolved / dismissed）的同 quote 不占位：重审可以再提", () => {
    const quote = "桌上的信还在原地";
    const existing = insertAnnotation(temp.db, {
      chapterId: "ch-1",
      quote,
      body: "上一轮的",
      now: "2026-12-01T10:00:00Z",
    });
    updateAnnotationStatus(temp.db, existing.id, "resolved", "2026-12-01T11:00:00Z");

    const result = runSubmitAnnotations(ctx(), { items: [{ kind: "structure", quote, body: "这一轮再看" }] });
    expect(result.details.created).toHaveLength(1);
    expect(result.details.skipped).toEqual([]);
    expect(listAnnotationsByChapter(temp.db, "ch-1")).toHaveLength(2);
  });

  it("装配缺 annotationReview ⇒ 抛装配错误（工具本不该出现在工具面里）", () => {
    expect(() =>
      runSubmitAnnotations(ctx({ annotationReview: undefined }), {
        items: [{ kind: "structure", quote: "他推开门，风灌了进来。", body: "意见" }],
      }),
    ).toThrow(/ToolContext\.annotationReview 缺失/);
  });

  it("空章（正文为空）⇒ 任何引文都报错（没有可锚定的原句）", () => {
    expect(() =>
      runSubmitAnnotations(ctx({ annotationReview: { chapterId: "ch-1", chapterText: "" } }), {
        items: [{ kind: "structure", quote: "随便一句", body: "意见" }],
      }),
    ).toThrow(/不是本章正文里的原句/);
  });

  it("超条数 / 空字段由 schema 挡（走 validateToolArgs，证明不是「run 里没截断」而已）", () => {
    const tool = { name: "submit_annotations", description: "", parameters: submitAnnotationsArgsSchema };
    const items = Array.from({ length: ANNOTATION_MAX_PER_SUBMISSION + 1 }, (_, index) => ({
      kind: "structure",
      quote: `第 ${index} 句`,
      body: `第 ${index} 条`,
    }));
    expect(() => validateToolArgs(tool, { items })).toThrow(/submit_annotations/);
    expect(() => validateToolArgs(tool, { items: items.slice(0, ANNOTATION_MAX_PER_SUBMISSION) })).not.toThrow();

    expect(() => validateToolArgs(tool, { items: [{ kind: "structure", quote: "", body: "意见" }] })).toThrow(/submit_annotations/);
    expect(() => validateToolArgs(tool, { items: [{ kind: "structure", quote: "一句话", body: "" }] })).toThrow(/submit_annotations/);
    expect(() =>
      validateToolArgs(tool, { items: [{ kind: "structure", quote: "甲".repeat(ANNOTATION_QUOTE_MAX_CHARS + 1), body: "意见" }] }),
    ).toThrow(/submit_annotations/);
  });

  it("kind 必填且只收 4 类：缺失 / general 都被 schema 拒", () => {
    const tool = { name: "submit_annotations", description: "", parameters: submitAnnotationsArgsSchema };
    const item = { quote: "一句话", body: "意见" };
    expect(() => validateToolArgs(tool, { items: [item] })).toThrow(/submit_annotations/);
    expect(() => validateToolArgs(tool, { items: [{ ...item, kind: "general" }] })).toThrow(/submit_annotations/);
    expect(() => validateToolArgs(tool, { items: [{ ...item, kind: "structure" }] })).not.toThrow();
  });

  it("空批次也被拒（items 至少一条：工具调用不该是空转）", () => {
    expect(() =>
      validateToolArgs(
        { name: "submit_annotations", description: "", parameters: submitAnnotationsArgsSchema },
        { items: [] },
      ),
    ).toThrow(/submit_annotations/);
  });
});
