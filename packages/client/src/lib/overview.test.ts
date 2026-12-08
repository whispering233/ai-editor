// 项目概览页的派生口径（纯函数）。契约：docs/ui/DESIGN.md §「项目概览页」；
// 书级三字段语义：docs/design/10-data-model.md §17。
//
// 重点：patch **只带变更键**（含清空 / 多键同改 / 全未改 → 空对象）、状态行条目与占位、
// 会话行压平截断、继续写作 / 阅读进度的章信息。
import { describe, expect, it } from "vitest";
import type {
  ChatSessionSummary,
  OutlineChapter,
  OutlineTree,
  OutlineVolume,
} from "@whispering233/ai-editor-shared";
import {
  OVERVIEW_ENTITY_ORDER,
  OVERVIEW_SESSION_LIMIT,
  OVERVIEW_SESSION_LINE_CHARS,
  PREMISE_CLAMP_LINES,
  STORY_CONCEPT_CLAMP_LINES,
  continueWritingInfo,
  overviewStatusItems,
  readingProgressInfo,
  recentSessionItems,
  sessionLineText,
  storyDraftDirty,
  storyNeedsExpand,
  storyPatch,
  summarizeOutline,
} from "./overview";
import type { StoryFields } from "./overview";

const chapter = (
  id: string,
  title: string,
  options: { textLength?: number; documentUpdatedAt?: string; deleted?: boolean; updatedAt?: string } = {},
): OutlineChapter => ({
  id,
  type: "chapter",
  title,
  updatedAt: options.updatedAt ?? "2026-12-01T00:00:00.000Z",
  ...(options.textLength === undefined && options.documentUpdatedAt === undefined
    ? {}
    : {
        metadata: {
          ...(options.textLength === undefined ? {} : { textLength: options.textLength }),
          ...(options.documentUpdatedAt === undefined
            ? {}
            : { documentUpdatedAt: options.documentUpdatedAt }),
        },
      }),
  ...(options.deleted === true ? { deleted: true } : {}),
});

const volume = (id: string, title: string, children: OutlineChapter[]): OutlineVolume => ({
  id,
  type: "volume",
  title,
  updatedAt: "2026-11-01T00:00:00.000Z",
  children,
});

function tree(children: OutlineTree["children"]): OutlineTree {
  return { id: "root", type: "root", schemaVersion: 1, children };
}

const fields = (patch: Partial<StoryFields> = {}): StoryFields => ({
  logline: "",
  premise: "",
  storyConcept: "",
  ...patch,
});

describe("storyPatch（只发变更键）", () => {
  it("只改一句话主线 → 请求体只有 logline", () => {
    expect(storyPatch(fields(), fields({ logline: "一个铸剑师" }))).toEqual({
      logline: "一个铸剑师",
    });
  });

  it("清空某字段 = 显式写空串（不是「不动」）", () => {
    expect(storyPatch(fields({ premise: "旧前提" }), fields({ premise: "" }))).toEqual({
      premise: "",
    });
  });

  it("两个字段同时改 → 两个键都在（故事构思用 snake_case）", () => {
    expect(
      storyPatch(
        fields({ logline: "旧", storyConcept: "旧构思" }),
        fields({ logline: "", storyConcept: "新构思" }),
      ),
    ).toEqual({ logline: "", story_concept: "新构思" });
  });

  it("三键都未改 → 空对象（调用点据此不发请求）", () => {
    const baseline = fields({ logline: "a", premise: "b", storyConcept: "c" });
    expect(storyPatch(baseline, { ...baseline })).toEqual({});
    expect(storyDraftDirty(baseline, { ...baseline })).toBe(false);
    expect(storyDraftDirty(baseline, { ...baseline, premise: "b " })).toBe(true);
  });
});

describe("summarizeOutline（卷 / 章 / 场 + 最近更新）", () => {
  it("递归计数并取树最大 updatedAt", () => {
    const summary = summarizeOutline(
      tree([
        volume("vol-1", "卷一", [
          chapter("ch-1", "一", { updatedAt: "2026-12-02T00:00:00.000Z" }),
          chapter("ch-2", "二", { updatedAt: "2026-12-05T00:00:00.000Z" }),
        ]),
      ]).children,
    );
    expect(summary.volumes).toBe(1);
    expect(summary.chapters).toBe(2);
    expect(summary.scenes).toBe(0);
    expect(summary.updatedAt).toBe("2026-12-05T00:00:00.000Z");
  });

  it("空树 → 全 0 且 updatedAt = null", () => {
    expect(summarizeOutline([])).toEqual({
      volumes: 0,
      chapters: 0,
      scenes: 0,
      updatedAt: null,
    });
  });
});

describe("overviewStatusItems（底部一行）", () => {
  it("条目顺序 = 语言 · 卷 · 章 · 场 · 四类实体 · 最近更新", () => {
    const items = overviewStatusItems({
      language: "zh",
      summary: { volumes: 2, chapters: 10, scenes: 3, updatedAt: null },
      entityTotals: { character: 5, setting: 2, location: 1, hook: 4 },
    });
    expect(items).toEqual([
      "中文",
      "卷 2",
      "章 10",
      "场 3",
      "人物 5",
      "设定 2",
      "地点 1",
      "伏笔 4",
      "最近更新 —",
    ]);
    // 实体顺序与并行请求同源（不另抄一份）
    expect(OVERVIEW_ENTITY_ORDER).toEqual(["character", "setting", "location", "hook"]);
  });

  it("未加载 / 单类失败 → 该处占位，已拿到的计数照常显示", () => {
    expect(
      overviewStatusItems({ language: "en", summary: null, entityTotals: { character: 0 } }),
    ).toEqual(["English", "卷 –", "章 –", "场 –", "人物 0", "设定 –", "地点 –", "伏笔 –", "最近更新 —"]);
  });
});

describe("sessionLineText / recentSessionItems（最近会话行）", () => {
  it("换行与连续空白压成单空格并去首尾空白", () => {
    expect(sessionLineText("  第一行\n第二行\t  第三行 ")).toBe("第一行 第二行 第三行");
  });

  it("超长补省略号（总长不超过上限）", () => {
    const text = sessionLineText("字".repeat(OVERVIEW_SESSION_LINE_CHARS + 20));
    expect(text).toHaveLength(OVERVIEW_SESSION_LINE_CHARS);
    expect(text.endsWith("…")).toBe(true);
  });

  it("只取前 N 条（不重排：服务端已按最后活动倒序）", () => {
    const sessions: ChatSessionSummary[] = Array.from(
      { length: OVERVIEW_SESSION_LIMIT + 2 },
      (_, index) => ({
        id: `s-${index}`,
        lastMessage: `第 ${index} 条`,
        messageCount: 1,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      }),
    );
    const items = recentSessionItems(sessions);
    expect(items.map((item) => item.id)).toEqual(["s-0", "s-1", "s-2"]);
    expect(items[0]).toEqual({
      id: "s-0",
      text: "第 0 条",
      updatedAt: "2026-12-02T00:00:00.000Z",
    });
  });
});

describe("storyNeedsExpand（只读摘要的「展开」判据）", () => {
  it("空文本不展开", () => {
    expect(storyNeedsExpand("", PREMISE_CLAMP_LINES)).toBe(false);
  });

  it("显式换行超过行数上限 → 展开", () => {
    expect(storyNeedsExpand("a\nb\nc\nd\ne", PREMISE_CLAMP_LINES)).toBe(true);
    expect(storyNeedsExpand("a\nb", PREMISE_CLAMP_LINES)).toBe(false);
  });

  it("故事构思只显示首行：有一点长度就给「展开」", () => {
    expect(storyNeedsExpand("短", STORY_CONCEPT_CLAMP_LINES)).toBe(false);
    expect(storyNeedsExpand("字".repeat(41), STORY_CONCEPT_CLAMP_LINES)).toBe(true);
  });
});

describe("continueWritingInfo（目标解析单源 = resolveWritingTarget）", () => {
  const outline = tree([
    volume("vol-1", "卷一", [
      chapter("ch-1", "第一章", { textLength: 1200, documentUpdatedAt: "2026-12-02T00:00:00.000Z" }),
      chapter("ch-2", "第二章", { textLength: 0, documentUpdatedAt: "2026-12-04T00:00:00.000Z" }),
    ]),
  ]);

  it("最近打开的章仍在可见树 → 用它，并带章号与字数", () => {
    expect(continueWritingInfo(outline, "ch-1")).toEqual({
      id: "ch-1",
      title: "第一章",
      label: "第1章",
      textLength: 1200,
    });
  });

  it("最近打开的章已失效 → 回退最近更新章（resolveWritingTarget 的既有回退）", () => {
    expect(continueWritingInfo(outline, "ch-dead")?.id).toBe("ch-2");
  });

  it("空树 / 树未加载 → null（页头按钮据此 disabled）", () => {
    expect(continueWritingInfo(null, "ch-1")).toBeNull();
    expect(continueWritingInfo(tree([volume("vol-1", "卷一", [])]), null)).toBeNull();
  });

  it("软删章不参与（编号与查找都跳过）", () => {
    const withDeleted = tree([
      volume("vol-1", "卷一", [
        chapter("ch-1", "第一章", { deleted: true }),
        chapter("ch-2", "第二章", { documentUpdatedAt: "2026-12-04T00:00:00.000Z" }),
      ]),
    ]);
    expect(continueWritingInfo(withDeleted, "ch-1")).toMatchObject({ id: "ch-2", label: "第1章" });
  });
});

describe("readingProgressInfo（阅读进度链接）", () => {
  const outline = tree([volume("vol-1", "卷一", [chapter("ch-1", "第一章"), chapter("ch-2", "第二章")])]);

  it("未设置 → null", () => {
    expect(readingProgressInfo(outline, null)).toBeNull();
  });

  it("命中 → 章号徽标文案", () => {
    expect(readingProgressInfo(outline, "ch-2")).toEqual({ id: "ch-2", label: "第2章" });
  });

  it("树未加载 / 章号解析不到 → 回退原 id（不假装有一章）", () => {
    expect(readingProgressInfo(null, "ch-9")).toEqual({ id: "ch-9", label: "ch-9" });
  });
});
