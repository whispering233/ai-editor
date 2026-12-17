import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INLINE_SUGGESTION_BEFORE_CHARS, MAX_INLINE_SUGGESTION_CHARS } from "@whispering233/ai-editor-shared";
import { copyText } from "./clipboard";
import { desktopBridge } from "./desktop";
import {
  acceptableSuggestion,
  buildInlineSuggestionBody,
  clampBeforeCursor,
  consumeAcceptance,
  createSuggestionAccumulator,
  isInlineSuggestionTrigger,
  textDeltaOfFrame,
} from "./inline-suggestion";
import { confirmLeave, setLeaveGuard } from "./leave-guard";
import { focusNewItem } from "./new-item-focus";
import { THEME_KEY, readStoredTheme, resolveInitialTheme, writeStoredTheme } from "./theme";
import {
  handleBeforeUnload,
  hasUnsavedChanges,
  resetUnsavedChanges,
  setUnsavedChanges,
  shouldGuardBeforeUnload,
} from "./unsaved-changes";

function setWindow(value: unknown): void {
  (globalThis as unknown as { window?: unknown }).window = value;
}

afterEach(() => {
  setLeaveGuard(null);
  resetUnsavedChanges();
  vi.unstubAllGlobals();
  delete (globalThis as unknown as { window?: unknown }).window;
});

function pendingConfirm() {
  let resolve!: (ok: boolean) => void;
  const promise = new Promise<boolean>((r) => (resolve = r));
  const guard = vi.fn(() => promise);
  return { guard, answer: resolve };
}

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

describe("confirmLeave", () => {
  it("无守卫：直接放行（书架 / 大纲等没注册守卫的页面）", async () => {
    await expect(confirmLeave()).resolves.toBe(true);
  });

  it("有守卫：转发守卫的答案（确认离开 → true / 取消 → false）", async () => {
    setLeaveGuard(async () => true);
    await expect(confirmLeave()).resolves.toBe(true);

    setLeaveGuard(async () => false);
    await expect(confirmLeave()).resolves.toBe(false);
  });

  it("在途确认不重入：并发两次只问一次，两个 promise 同值", async () => {
    const { guard, answer } = pendingConfirm();
    setLeaveGuard(guard);

    const first = confirmLeave();
    const second = confirmLeave();
    expect(guard).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);

    answer(false);
    await expect(Promise.all([first, second])).resolves.toEqual([false, false]);
  });

  it("在途确认落地后解锁：下一次再问会重新弹框", async () => {
    const { guard, answer } = pendingConfirm();
    setLeaveGuard(guard);

    const first = confirmLeave();
    answer(true);
    await expect(first).resolves.toBe(true);

    const second = confirmLeave();
    expect(guard).toHaveBeenCalledTimes(2);
    answer(true);
    await expect(second).resolves.toBe(true);
  });

  it("注销后放行（变干净 / 页面卸载不再拦离开）", async () => {
    const { guard } = pendingConfirm();
    setLeaveGuard(guard);
    setLeaveGuard(null);

    await expect(confirmLeave()).resolves.toBe(true);
    expect(guard).not.toHaveBeenCalled();
  });
});

const baseKey = { key: "Enter", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

describe("触发键", () => {
  it("Ctrl/Cmd+Enter 触发；Ctrl+Space 不参与（中文输入法中英切换）", () => {
    expect(isInlineSuggestionTrigger({ ...baseKey, ctrlKey: true })).toBe(true);
    expect(isInlineSuggestionTrigger({ ...baseKey, metaKey: true })).toBe(true);
    expect(isInlineSuggestionTrigger(baseKey)).toBe(false);
    expect(isInlineSuggestionTrigger({ ...baseKey, ctrlKey: true, altKey: true })).toBe(false);
    expect(isInlineSuggestionTrigger({ ...baseKey, ctrlKey: true, shiftKey: true })).toBe(false);
    expect(isInlineSuggestionTrigger({ ...baseKey, key: " ", ctrlKey: true })).toBe(false);
  });

  it("输入法组合态不触发（Enter 是在确认候选）", () => {
    expect(isInlineSuggestionTrigger({ ...baseKey, ctrlKey: true, isComposing: true })).toBe(false);
  });
});

describe("请求体", () => {
  it("光标前文本留尾裁到上界", () => {
    const long = "早".repeat(INLINE_SUGGESTION_BEFORE_CHARS) + "近";
    const clamped = clampBeforeCursor(long);
    expect(clamped.length).toBe(INLINE_SUGGESTION_BEFORE_CHARS);
    expect(clamped.endsWith("近")).toBe(true);

    const body = buildInlineSuggestionBody("ch-1", long);
    expect(body.context.completion.chapter_id).toBe("ch-1");
    expect(body.context.completion.before_cursor.length).toBe(INLINE_SUGGESTION_BEFORE_CHARS);
  });
});

describe("流式累积", () => {
  it("显示即裁：越过换行 / 字面上限后不再增长，且给出中止信号", () => {
    const acc = createSuggestionAccumulator();
    expect(acc.push("他推开门。")).toEqual({ text: "他推开门。", abort: false });
    const crossed = acc.push("\n门后有人。");
    expect(crossed.abort).toBe(true);
    expect(crossed.text).not.toContain("\n");
    expect(crossed.text).toBe("他推开门。");
  });

  it("纯空白 / 空串不可采纳", () => {
    expect(acceptableSuggestion("")).toBeNull();
    expect(acceptableSuggestion("   ")).toBeNull();
    expect(acceptableSuggestion("他推开门。")).toBe("他推开门。");
  });
});

describe("帧解析", () => {
  it("只认正文增量（思维链增量 / 其它帧 → null）", () => {
    expect(textDeltaOfFrame({ assistantMessageEvent: { type: "text_delta", delta: "他" } })).toBe("他");
    expect(textDeltaOfFrame({ assistantMessageEvent: { type: "thinking_delta", delta: "想" } })).toBeNull();
    expect(textDeltaOfFrame({})).toBeNull();
    expect(textDeltaOfFrame(null)).toBeNull();
  });

  it("上限是输出上界（不是光标前上界）", () => {
    expect(MAX_INLINE_SUGGESTION_CHARS).toBeLessThan(INLINE_SUGGESTION_BEFORE_CHARS);
  });
});

describe("采纳抑制的记账", () => {
  it.each<[string, Array<[number, number, { countable: number; remaining: number }]>]>([
    ["没有额度时原样入账", [[0, 37, { countable: 37, remaining: 0 }]]],
    ["额度覆盖整笔增量：不计入，额度递减", [[158, 41, { countable: 0, remaining: 117 }], [117, 113, { countable: 0, remaining: 4 }]]],
    ["额度刚好用尽", [[158, 158, { countable: 0, remaining: 0 }]]],
    ["增量大于额度：只豁免额度那部分，余额照常计入", [[10, 25, { countable: 15, remaining: 0 }]]],
    ["删除原样放行且不消耗额度（否则额度自己变大、删除被吞）", [[40, -6, { countable: -6, remaining: 40 }], [40, 0, { countable: 0, remaining: 40 }]]],
  ])("%s", (_title, cases) => {
    for (const [quota, delta, expected] of cases) expect(consumeAcceptance(quota, delta)).toEqual(expected);
  });

  it("一次采纳被拆成多笔增量也扣得干净（实测 158 = 41 + 113）", () => {
    const first = consumeAcceptance(158, 41);
    const second = consumeAcceptance(first.remaining, 113);
    expect(first.countable + second.countable).toBe(0);
    expect(second.remaining).toBe(4);
  });
});

describe("copyText：剪贴板写入", () => {
  it("写成功 → true，且原样写入传入文本", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await expect(copyText("## 原始 markdown")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("## 原始 markdown");
  });

  it("权限被拒 / 写入抛错 → false（不抛）", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    await expect(copyText("x")).resolves.toBe(false);
  });

  it("能力缺失（无 clipboard / 无 writeText）→ false（不抛）", async () => {
    vi.stubGlobal("navigator", {});
    await expect(copyText("x")).resolves.toBe(false);
    vi.stubGlobal("navigator", { clipboard: {} });
    await expect(copyText("x")).resolves.toBe(false);
  });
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

describe("resolveInitialTheme：持久化值优先，首访跟随系统", () => {
  it("有持久化值时只认它（系统偏好不覆盖用户选择）", () => {
    expect(resolveInitialTheme("light", true)).toBe("light");
    expect(resolveInitialTheme("dark", false)).toBe("dark");
  });

  it("无持久化值时跟随系统", () => {
    expect(resolveInitialTheme(null, true)).toBe("dark");
    expect(resolveInitialTheme(null, false)).toBe("light");
  });

  it("非法 / 空串按「没有持久化值」处理（跟随系统）", () => {
    expect(resolveInitialTheme("", true)).toBe("dark");
    expect(resolveInitialTheme("sepia", false)).toBe("light");
  });
});

describe("index.html 的 FOUC 脚本与 lib/theme 同口径", () => {
  const html = readFileSync(join(fileURLToPath(new URL("../../", import.meta.url)), "index.html"), "utf8");

  it("读同一个 key，且缺省分支查 prefers-color-scheme", () => {
    expect(html).toContain(THEME_KEY);
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain('stored !== "light"');
  });

  it("prefersDark 在 try 之前（存储失败时仍跟随系统）", () => {
    const script = html.slice(html.indexOf("<script>"), html.indexOf("</script>"));
    const prefersDarkAt = script.indexOf("prefersDark");
    const tryAt = script.indexOf("try {");
    expect(prefersDarkAt).toBeGreaterThan(-1);
    expect(tryAt).toBeGreaterThan(-1);
    expect(prefersDarkAt).toBeLessThan(tryAt);
    expect(script).toContain("var stored = null");
  });
});

describe("readStoredTheme / writeStoredTheme：存储不可用时退化", () => {
  it("window 缺失（SSR / node）时读返回 null、写静默", () => {
    expect(readStoredTheme()).toBeNull();
    expect(() => writeStoredTheme("dark")).not.toThrow();
  });

  it("getItem / setItem 抛错时读回 null、写静默（隐私模式 / 配额满）", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("quota");
        },
      },
    });
    expect(readStoredTheme()).toBeNull();
    expect(() => writeStoredTheme("dark")).not.toThrow();
  });

  it("localStorage 属性访问本身抛错时同样退化", () => {
    vi.stubGlobal(
      "window",
      Object.defineProperty({}, "localStorage", {
        get() {
          throw new Error("blocked");
        },
      }),
    );
    expect(readStoredTheme()).toBeNull();
    expect(() => writeStoredTheme("dark")).not.toThrow();
  });

  it("正常路径读写同一个 key", () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", { localStorage: { getItem: () => "dark", setItem } });
    expect(readStoredTheme()).toBe("dark");
    writeStoredTheme("light");
    expect(setItem).toHaveBeenCalledWith(THEME_KEY, "light");
  });
});

describe("未落盘登记（多来源）", () => {
  it("任一来源脏即真；撤销最后一个来源后回落为假", () => {
    expect(hasUnsavedChanges()).toBe(false);
    setUnsavedChanges("chapter", true);
    expect(hasUnsavedChanges()).toBe(true);
    setUnsavedChanges("guard", true);
    setUnsavedChanges("chapter", false);
    expect(hasUnsavedChanges()).toBe(true);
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
