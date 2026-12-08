// 实体悬停卡纯函数测试（位置四向 clamp + 三类摘要投影）
import { describe, expect, it } from "vitest";
import type { EntityDirectoryItem } from "@whispering233/ai-editor-shared";
import { entityCardPosition, entitySummaryLines } from "./entity-card";

const viewport = { width: 1000, height: 800 };
const cardSize = { width: 280, height: 120 };

describe("entityCardPosition", () => {
  it("下方放得下 → below，left 对齐锚点", () => {
    expect(
      entityCardPosition({
        anchorRect: { left: 100, top: 100, width: 50, height: 20 },
        cardSize,
        viewport,
      }),
    ).toEqual({ top: 126, left: 100, placement: "below" });
  });

  it("下方放不下 → above", () => {
    expect(
      entityCardPosition({
        anchorRect: { left: 100, top: 700, width: 50, height: 20 },
        cardSize,
        viewport,
      }),
    ).toEqual({ top: 574, left: 100, placement: "above" });
  });

  it("左贴边 clamp 到 margin", () => {
    expect(
      entityCardPosition({
        anchorRect: { left: 2, top: 100, width: 50, height: 20 },
        cardSize,
        viewport,
      }).left,
    ).toBe(8);
  });

  it("右贴边 clamp 到视口内", () => {
    expect(
      entityCardPosition({
        anchorRect: { left: 900, top: 100, width: 50, height: 20 },
        cardSize,
        viewport,
      }).left,
    ).toBe(712);
  });
});

const item = (type: EntityDirectoryItem["type"], summary: Record<string, unknown>): EntityDirectoryItem => ({
  id: "x",
  type,
  name: "名字",
  summary,
  createdAt: "",
  updatedAt: "",
});

describe("entitySummaryLines", () => {
  it("人物：定位 / 简介 / 动机，空字段不出现", () => {
    expect(
      entitySummaryLines(item("character", { role: "主角", description: "剑客", motivation: "" })),
    ).toEqual([
      { label: "定位", value: "主角" },
      { label: "简介", value: "剑客" },
    ]);
  });

  it("设定：分类（数组用顿号）+ 简介", () => {
    expect(
      entitySummaryLines(item("setting", { tags: ["世界", "", "规则"], description: "纹路" })),
    ).toEqual([
      { label: "分类", value: "世界、规则" },
      { label: "简介", value: "纹路" },
    ]);
  });

  it("地点：类型 + 简介；空摘要 → []", () => {
    expect(entitySummaryLines(item("location", { type: "塔", description: "塔内无风" }))).toEqual([
      { label: "类型", value: "塔" },
      { label: "简介", value: "塔内无风" },
    ]);
    expect(entitySummaryLines(item("location", {}))).toEqual([]);
  });
});
