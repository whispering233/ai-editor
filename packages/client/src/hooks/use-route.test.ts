// parseHashRoute 纯函数单测（T7.1 路由骨架）
import { describe, expect, it } from "vitest";
import { parseHashRoute } from "./use-route";

describe("parseHashRoute", () => {
  it("空 hash 解析为根路由", () => {
    expect(parseHashRoute("")).toEqual({ path: "/", segments: [], isFallback: false });
  });

  it("根 hash 解析为根路由", () => {
    expect(parseHashRoute("#/")).toEqual({ path: "/", segments: [], isFallback: false });
  });

  it("解析二级路由（大纲）", () => {
    expect(parseHashRoute("#/outline")).toEqual({
      path: "/outline",
      segments: ["outline"],
      isFallback: false,
    });
  });

  it("解析实体详情三级路由", () => {
    expect(parseHashRoute("#/entities/character/char-abc")).toEqual({
      path: "/entities/character/char-abc",
      segments: ["entities", "character", "char-abc"],
      isFallback: false,
    });
  });

  it("尾斜杠不产生空段", () => {
    expect(parseHashRoute("#/entities/character/")).toEqual({
      path: "/entities/character",
      segments: ["entities", "character"],
      isFallback: false,
    });
  });

  it("未知 hash 回退根路由", () => {
    const route = parseHashRoute("#/unknown-page");
    expect(route.isFallback).toBe(true);
    expect(route.path).toBe("/");
    expect(route.segments).toEqual([]);
  });

 // 一级化：新段解析 + 旧址段仍属已知（main.tsx 重定向，不误判回退）
  it.each([
    ["#/characters", ["characters"]],
    ["#/characters/char-abc", ["characters", "char-abc"]],
    ["#/setting", ["setting"]],
    ["#/locations/set-abc", ["locations", "set-abc"]],
    ["#/relations", ["relations"]],
    ["#/hooks/hook-abc", ["hooks", "hook-abc"]],
    ["#/timepoints/tp-abc", ["timepoints", "tp-abc"]],
    ["#/preferences", ["preferences"]],
    ["#/debug", ["debug"]], // 调试模式（一级页；无子路径）
    ["#/overview", ["overview"]],
    // 写作页：无选中章 + 章正文两态（写作页 = 一级页，见 DESIGN.md `writing-page`）
    ["#/writing", ["writing"]],
    ["#/writing/ch-1", ["writing", "ch-1"]],
    ["#/entities/character", ["entities", "character"]], // 旧址：已知段，redirect 兜底
    ["#/settings", ["settings"]],
    ["#/practice", ["practice"]],
    ["#/practice/sample-1", ["practice", "sample-1"]],
    // 练习工作区其余四页（卡 6）：三张素材页 + 自由练习（含子路径）
    ["#/author", ["author"]],
    ["#/works", ["works"]],
    ["#/style", ["style"]],
    ["#/free", ["free"]],
    ["#/free/piece-1", ["free", "piece-1"]],
    // 剧情推演（三形态：无选中 + session / draft 两种带 id 形态，中段是判别键）
    ["#/deduction", ["deduction"]],
    ["#/deduction/session/dd-1", ["deduction", "session", "dd-1"]],
    ["#/deduction/draft/df-1", ["deduction", "draft", "df-1"]],
  ])("一级化新段解析 %s", (hash, segments) => {
    expect(parseHashRoute(hash)).toEqual({
      path: `/${(segments as string[]).join("/")}`,
      segments,
      isFallback: false,
    });
  });
});


  it("references 参考资料段解析（1 段列表 / 2 段详情）", () => {
    expect(parseHashRoute("#/references")).toEqual({ path: "/references", segments: ["references"], isFallback: false });
    expect(parseHashRoute("#/references/ref-abc")).toEqual({ path: "/references/ref-abc", segments: ["references", "ref-abc"], isFallback: false });
  });

  it("manuscript 章正文段解析（卡 12.5：2 段 = #/manuscript/:chapterId）", () => {
    expect(parseHashRoute("#/manuscript/ch-1")).toEqual({
      path: "/manuscript/ch-1",
      segments: ["manuscript", "ch-1"],
      isFallback: false,
    });
 // 1 段（缺章 id）也是已知段：由 main.tsx `ReplaceTo` replace 回大纲页，不当作未知 hash 回退
    expect(parseHashRoute("#/manuscript").isFallback).toBe(false);
  });
