import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import Settings from "./Settings";

function setWindow(value: unknown): void {
  (globalThis as unknown as { window?: unknown }).window = value;
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const BRIDGE = {
  pickDirectory: async () => null,
  getLibraryRoot: async () => "/books",
  changeLibraryRoot: async () => null,
};

describe("设置页二级 tab", () => {
  it("浏览器形态（无桥）：无「通用」，顺序 = AI 模型 → 高级 → 项目规则 → 备份 → 快捷键", () => {
    const html = renderToString(<Settings />);
    expect(html).not.toContain("通用");
    expect(html.indexOf("高级")).toBeGreaterThan(html.indexOf("AI 模型"));
    expect(html.indexOf("高级")).toBeLessThan(html.indexOf("项目规则"));
    const order = ["AI 模型", "高级", "项目规则", "备份", "快捷键"].map((label) => html.indexOf(label));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("桌面版（有桥）：「通用」排在首位，「快捷键」仍在末位", () => {
    setWindow({ aiEditorDesktop: BRIDGE });
    const html = renderToString(<Settings />);
    expect(html).toContain("通用");
    expect(html.indexOf("通用")).toBeLessThan(html.indexOf("AI 模型"));
    expect(html.indexOf("快捷键")).toBeGreaterThan(html.indexOf("备份"));
  });
});
