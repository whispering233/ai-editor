// 保存快捷键契约测试：谓词判定 + 注册栈后进先出 + keydown 流程（只保存，不生成存档 / 不请求备份端点）。
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isSaveShortcut,
  registerSaveHandler,
  resolveSaveKeydown,
  runSaveShortcut,
  SAVE_SHORTCUT_KEY,
  triggerSaveShortcut,
} from "./save-shortcut";

const key = (over: Partial<Parameters<typeof isSaveShortcut>[0]> = {}) => ({
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  key: "s",
  ...over,
});

/** 注册栈为模块级状态：用例注册的 handler 逐个在 afterEach 注销，用例间互不污染 */
const disposers: Array<() => void> = [];
function register(handler: () => void | Promise<void>): () => void {
  const dispose = registerSaveHandler(handler);
  disposers.push(dispose);
  return dispose;
}
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isSaveShortcut", () => {
  it("Ctrl+S / Cmd+S / 大写 S 命中；单键、Shift、Alt、其他键不命中", () => {
    expect(isSaveShortcut(key({ ctrlKey: true }))).toBe(true);
    expect(isSaveShortcut(key({ metaKey: true }))).toBe(true);
    expect(isSaveShortcut(key({ ctrlKey: true, key: "S" }))).toBe(true);
    expect(isSaveShortcut(key())).toBe(false);
    expect(isSaveShortcut(key({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isSaveShortcut(key({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(isSaveShortcut(key({ ctrlKey: true, key: "k" }))).toBe(false);
  });

  it("判定用的主键 = 导出的 SAVE_SHORTCUT_KEY（设置页清单引用同一常量）", () => {
    expect(isSaveShortcut(key({ ctrlKey: true, key: SAVE_SHORTCUT_KEY }))).toBe(true);
    expect(isSaveShortcut(key({ ctrlKey: true, key: SAVE_SHORTCUT_KEY.toUpperCase() }))).toBe(true);
  });
});

describe("保存注册栈", () => {
  it("后注册者优先；注销后回落到前一个；空栈返回 null", async () => {
    const calls: string[] = [];
    const unregisterPage = register(() => calls.push("page"));
    const unregisterInline = register(() => calls.push("inline"));

    const first = triggerSaveShortcut();
    expect(first).not.toBeNull();
    await first;
    expect(calls).toEqual(["inline"]); // 行内编辑晚于页面注册 → 优先

    unregisterInline();
    await triggerSaveShortcut();
    expect(calls).toEqual(["inline", "page"]); // 编辑退出 → 回落页面保存

    unregisterPage();
    expect(triggerSaveShortcut()).toBeNull(); // 无注册者：本页没有保存动作
    expect(calls).toEqual(["inline", "page"]);
  });

  it("异步保存动作被等待（返回值即 handler 的 Promise）", async () => {
    let done = false;
    register(async () => {
      await Promise.resolve();
      done = true;
    });
    const pending = triggerSaveShortcut();
    expect(done).toBe(false);
    await pending;
    expect(done).toBe(true);
  });

  it("重复注销幂等（cleanup 双调用不误删其他注册者）", () => {
    const calls: string[] = [];
    const unregister = register(() => calls.push("a"));
    unregister();
    unregister();
    expect(triggerSaveShortcut()).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("runSaveShortcut（keydown 的流程）", () => {
  it("只触发栈顶保存动作，且不调用任何备份端点（快捷键与备份入口解耦）", async () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchSpy);
    const saved: number[] = [];
    register(() => {
      saved.push(1);
    });

    runSaveShortcut();
    await vi.waitFor(() => expect(saved).toEqual([1]));
    expect(fetchSpy).not.toHaveBeenCalled(); // 不写 .backups/、不推云端
  });

  it("无保存动作：什么都不做（不请求、不提示）", () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchSpy);
    expect(() => runSaveShortcut()).not.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("保存动作返回 false（页面失败分支）→ 不抛错、不再有任何后续动作", async () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchSpy);
    let settled = false;
    register(async () => {
      settled = true;
      return false;
    });

    runSaveShortcut();
    await vi.waitFor(() => expect(settled).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 0)); // 让 .then 回调排空
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("保存失败：只记日志（错误 UI 归各页），不请求备份端点", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchSpy = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchSpy);
    register(async () => {
      throw new Error("boom");
    });

    runSaveShortcut();
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("模块导出面不再有存档入口（快捷键只有保存一条路径）", async () => {
    const mod: Record<string, unknown> = await import("./save-shortcut");
    expect(Object.keys(mod).filter((name) => /archive/i.test(name))).toEqual([]);
  });
});

// hook 层（useSaveShortcut 的 ref 转发 + enabled 门禁）依赖 React/浏览器运行时，
// 由纯函数层契约 + 各页面 typecheck 覆盖；vitest 未引入 @testing-library，不做 renderHook。

describe("resolveSaveKeydown（keydown 判定）", () => {
  const event = (
    over: { repeat?: boolean } & Partial<Parameters<typeof isSaveShortcut>[0]> = {},
  ) => {
    const preventDefault = vi.fn();
    return {
      preventDefault,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      key: "s",
      repeat: false,
      ...over,
    };
  };

  it("命中快捷键 → preventDefault 并继续保存", () => {
    const e = event({ ctrlKey: true });
    expect(resolveSaveKeydown(e)).toBe(true);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
  });

  it("长按重复帧 → 仍 preventDefault，但不再保存（否则重复帧会落出浏览器原生保存框）", () => {
    const e = event({ ctrlKey: true, repeat: true });
    expect(resolveSaveKeydown(e)).toBe(false);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
  });

  it("非快捷键 → 不 preventDefault、不保存", () => {
    const e = event();
    expect(resolveSaveKeydown(e)).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
});
