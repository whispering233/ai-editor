// 人物正文提及扫描的纯函数测试（第一版仅人物；契约 docs/api/30-api-entity.md）
import { describe, expect, it } from "vitest";
import {
  collectCharacterMentions,
  type MentionChapterInput,
  type MentionTarget,
} from "./mentions.js";
import type { EntityNameEntry } from "@whispering233/ai-editor-shared";

const chapter = (id: string, text: string, number = 1): MentionChapterInput => ({
  chapterId: id,
  chapterLabel: `第${number}章`,
  chapterTitle: id,
  chapterNumber: number,
  text,
});

function collect(
  target: MentionTarget,
  entities: EntityNameEntry[],
  chapters: MentionChapterInput[],
  snippetsPerChapter = 3,
  snippetContextChars = 20,
) {
  return collectCharacterMentions({ target, entities, chapters, snippetsPerChapter, snippetContextChars });
}

describe("collectCharacterMentions（最长优先 + 目标词过滤）", () => {
  it("「顾明」不误命中「顾明远」，但仍命中独立的「顾明」", () => {
    const scan = collect({ name: "顾明" }, [{ name: "顾明" }, { name: "顾明远" }], [
      chapter("ch-1", "顾明远看着顾明。"),
    ]);
    expect(scan.items).toHaveLength(1);
    expect(scan.items[0]!.count).toBe(1);
    expect(scan.totalMentions).toBe(1);
  });

  it("只有更长名字（无双词实体）时，短名不会命中其子串（词典内最长优先）", () => {
    const scan = collect({ name: "顾明" }, [{ name: "顾明远" }], [chapter("ch-1", "顾明远来了。")]);
    expect(scan.items).toEqual([]);
  });

  it("name + alias 都计入目标词；alias 单值", () => {
    const scan = collect({ name: "绘梨衣", alias: "小绘" }, [{ name: "绘梨衣", alias: "小绘" }], [
      chapter("ch-1", "小绘来了，绘梨衣没来。"),
    ]);
    expect(scan.items[0]!.count).toBe(2);
    expect(scan.totalMentions).toBe(2);
  });

  it("一个词够长、另一个是单字 → 仍可索引，只索引够长的那个", () => {
    const scan = collect({ name: "绘梨衣", alias: "小" }, [{ name: "绘梨衣", alias: "小" }], [
      chapter("ch-1", "小绘 绘梨衣。"),
    ]);
    expect(scan.indexable).toBe(true);
    expect(scan.items[0]!.count).toBe(1); // 「小」不入词典
  });

  it("名称与别名都短于最小词长 → indexable:false，不返回命中", () => {
    const scan = collect({ name: "甲", alias: "乙" }, [{ name: "甲", alias: "乙" }], [
      chapter("ch-1", "甲乙丙。"),
    ]);
    expect(scan).toEqual({
      items: [],
      totalChapters: 0,
      totalMentions: 0,
      first: null,
      indexable: false,
    });
  });
});

describe("collectCharacterMentions（ASCII 边界）", () => {
  it("Ann 不命中 Anna / xAnn；句末的 Ann 命中", () => {
    const scan = collect({ name: "Ann" }, [{ name: "Ann" }], [chapter("ch-1", "Anna, xAnn, Ann.")]);
    expect(scan.items[0]!.count).toBe(1);
  });

  it("词典里有更长的 Anna 时，目标 Ann 只命中独立的 Ann", () => {
    const scan = collect({ name: "Ann" }, [{ name: "Ann" }, { name: "Anna" }], [
      chapter("ch-1", "Anna and Ann"),
    ]);
    expect(scan.items[0]!.count).toBe(1);
  });

  it("中文名不做 ASCII 空格边界（紧贴标点也命中）", () => {
    const scan = collect({ name: "顾明" }, [{ name: "顾明" }], [chapter("ch-1", "（顾明）说。")]);
    expect(scan.items[0]!.count).toBe(1);
  });
});

describe("collectCharacterMentions（章序 / 摘录 / 首次）", () => {
  it("按输入章序返回；first = 第一个有命中的章", () => {
    const scan = collect({ name: "顾明" }, [{ name: "顾明" }], [
      chapter("ch-1", "没有。", 1),
      chapter("ch-2", "顾明出现。", 2),
      chapter("ch-3", "顾明又来。", 3),
    ]);
    expect(scan.items.map((item) => item.chapterId)).toEqual(["ch-2", "ch-3"]);
    expect(scan.first).toEqual({
      chapterId: "ch-2",
      chapterLabel: "第2章",
      chapterTitle: "ch-2",
      chapterNumber: 2,
    });
    expect(scan.totalChapters).toBe(2);
  });

  it("每章摘录去重并受条数上限约束", () => {
    const scan = collect({ name: "顾明" }, [{ name: "顾明" }], [
      chapter("ch-1", "顾明 顾明 顾明 顾明"),
    ], 2, 100);
    expect(scan.items[0]!.count).toBe(4);
    expect(scan.items[0]!.snippets).toEqual(["顾明 顾明 顾明 顾明"]);
  });

  it("摘录带上下文，截断处加省略号；空白压成单空格", () => {
    const scan = collect({ name: "顾明" }, [{ name: "顾明" }], [
      chapter("ch-1", "前文很长的内容\n顾明  出现在这里，后面还有很长的内容"),
    ], 3, 4);
    expect(scan.items[0]!.snippets[0]).toContain("顾明");
    expect(scan.items[0]!.snippets[0]).toContain("…");
    expect(scan.items[0]!.snippets[0]).not.toContain("\n");
    expect(scan.items[0]!.snippets[0]).not.toContain("  ");
  });

  it("空章 / 无命中章不出现在 items", () => {
    const scan = collect({ name: "顾明" }, [{ name: "顾明" }], [
      chapter("ch-1", ""),
      chapter("ch-2", "别的人。"),
    ]);
    expect(scan.items).toEqual([]);
    expect(scan.totalChapters).toBe(0);
    expect(scan.totalMentions).toBe(0);
    expect(scan.first).toBeNull();
  });
});