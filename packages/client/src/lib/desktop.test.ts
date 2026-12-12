import { afterEach, describe, expect, it } from "vitest";
import { desktopBridge } from "./desktop";

function setWindow(value: unknown): void {
  (globalThis as unknown as { window?: unknown }).window = value;
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe("desktopBridge", () => {
  it("SSR / 无 window → null", () => {
    expect(desktopBridge()).toBeNull();
  });

  it("浏览器形态（无 preload 桥）→ null", () => {
    setWindow({});
    expect(desktopBridge()).toBeNull();
  });

  it("桥形状非法（pickDirectory 缺失或非函数）→ null", () => {
    setWindow({ aiEditorDesktop: {} });
    expect(desktopBridge()).toBeNull();
    setWindow({ aiEditorDesktop: { pickDirectory: "nope" } });
    expect(desktopBridge()).toBeNull();
  });

  it("桌面版（合法桥）→ 返回该桥", () => {
    const bridge = {
      pickDirectory: async () => "/books/mine",
      getLibraryRoot: async () => "/books",
      changeLibraryRoot: async () => null,
      onFlushRequest: () => () => {},
    };
    setWindow({ aiEditorDesktop: bridge });
    expect(desktopBridge()).toBe(bridge);
  });
});
