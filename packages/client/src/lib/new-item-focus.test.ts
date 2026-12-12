import { afterEach, describe, expect, it, vi } from "vitest";
import { focusNewItem } from "./new-item-focus";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("focusNewItem", () => {
  it("命中：滚动到视口中部 + 聚焦 + 返回 true", () => {
    const el = { focus: vi.fn(), scrollIntoView: vi.fn() };
    vi.stubGlobal("document", { querySelector: () => el });

    expect(focusNewItem('[data-x="1"]')).toBe(true);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(el.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("未命中：返回 false（调用方静默忽略）", () => {
    vi.stubGlobal("document", { querySelector: () => null });

    expect(focusNewItem('[data-x="1"]')).toBe(false);
  });
});
