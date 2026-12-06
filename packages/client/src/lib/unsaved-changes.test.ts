// 浏览器形态关窗 / 刷新提示的契约测试（`lib/unsaved-changes.ts`）：
// 多来源登记、beforeunload 只在有改动时拦、只浏览器形态挂（桌面版走 flush 握手）。
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handleBeforeUnload,
  hasUnsavedChanges,
  resetUnsavedChanges,
  setUnsavedChanges,
  shouldGuardBeforeUnload,
} from "./unsaved-changes";

afterEach(() => {
  resetUnsavedChanges();
  vi.unstubAllGlobals();
});

describe("未落盘登记（多来源）", () => {
  it("任一来源脏即真；撤销最后一个来源后回落为假", () => {
    expect(hasUnsavedChanges()).toBe(false);
    setUnsavedChanges("chapter", true);
    expect(hasUnsavedChanges()).toBe(true);
    setUnsavedChanges("guard", true);
    setUnsavedChanges("chapter", false);
    expect(hasUnsavedChanges()).toBe(true); // guard 仍脏
    setUnsavedChanges("guard", false);
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("重复登记 / 撤销不存在的来源都幂等", () => {
    setUnsavedChanges("a", true);
    setUnsavedChanges("a", true);
    setUnsavedChanges("b", false);
    expect(hasUnsavedChanges()).toBe(true);
    setUnsavedChanges("a", false);
    setUnsavedChanges("a", false);
    expect(hasUnsavedChanges()).toBe(false);
  });
});

describe("beforeunload 判定", () => {
  const event = () => ({ preventDefault: vi.fn(), returnValue: "" });

  it("有未落盘改动 → preventDefault + 清空 returnValue", () => {
    setUnsavedChanges("chapter", true);
    const e = event();
    handleBeforeUnload(e);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
    expect(e.returnValue).toBe("");
  });

  it("没有改动 → 不拦（不打扰只读用户）", () => {
    const e = event();
    handleBeforeUnload(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
});

describe("形态判定（只浏览器形态挂）", () => {
  it("无 window（SSR / 测试环境）→ 不挂", () => {
    expect(shouldGuardBeforeUnload()).toBe(false);
  });

  it("有桌面桥 → 不挂（桌面版走 flush 握手）", () => {
    vi.stubGlobal("window", { aiEditorDesktop: { pickDirectory: () => null } });
    expect(shouldGuardBeforeUnload()).toBe(false);
  });

  it("浏览器形态（无桌面桥）→ 挂", () => {
    vi.stubGlobal("window", {});
    expect(shouldGuardBeforeUnload()).toBe(true);
  });
});
