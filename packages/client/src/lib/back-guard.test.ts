import { describe, expect, it, vi } from "vitest";
import { createBackGuard, type BackGuardHistory } from "./back-guard";

function fakeHistory(onSentinel = false, initialHref = "http://x/#/page") {
  const calls: string[] = [];
  let sentinel = onSentinel;
  let href = initialHref;
  const history: BackGuardHistory = {
    pushSentinel: () => {
      calls.push("push");
      sentinel = true;
    },
    onSentinel: () => sentinel,
    currentHref: () => href,
    back: () => {
      calls.push("back");
      sentinel = false;
    },
  };
  return {
    calls,
    history,
    leaveSentinel: () => (sentinel = false),
    navigateTo: (next: string) => {
      sentinel = false;
      href = next;
    },
    backToSentinel: () => {
      sentinel = true;
      href = "http://x/#/page";
    },
  };
}

function pendingConfirm() {
  let resolve!: (ok: boolean) => void;
  const promise = new Promise<boolean>((r) => (resolve = r));
  return { confirm: vi.fn(() => promise), answer: resolve };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("哨兵挂载", () => {
  it("不脏不挂；变脏挂一条；重复变脏不重复挂", () => {
    const { calls, history } = fakeHistory();
    const guard = createBackGuard(history, vi.fn(async () => true));

    guard.setDirty(false);
    expect(calls).toEqual([]);

    guard.setDirty(true);
    guard.setDirty(true);
    expect(calls).toEqual(["push"]);
  });
});

describe("popstate", () => {
  it("没有哨兵：不弹框、不动历史（守卫未覆盖的历史操作）", async () => {
    const { calls, history } = fakeHistory();
    const { confirm } = pendingConfirm();
    const guard = createBackGuard(history, confirm);

    guard.handlePopState();
    await settle();
    expect(confirm).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("有哨兵 + 取消：重新 push 一条复位，不真正后退", async () => {
    const { calls, history } = fakeHistory();
    const { confirm, answer } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    calls.length = 0;

    guard.handlePopState();
    expect(confirm).toHaveBeenCalledTimes(1);
    answer(false);
    await settle();

    expect(calls).toEqual(["push"]);
  });

  it("有哨兵 + 确认：真正 back 一次；紧接着的回声 popstate 不再弹框", async () => {
    const { calls, history } = fakeHistory();
    const { confirm, answer } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    calls.length = 0;

    guard.handlePopState();
    answer(true);
    await settle();
    expect(calls).toEqual(["back"]);

    guard.handlePopState();
    await settle();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["back"]);
  });

  it("在途期间再按后退：不叠第二个确认框，确认落地后也不再 back（浏览器已退一格）", async () => {
    const { calls, history } = fakeHistory();
    const { confirm, answer } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    calls.length = 0;

    guard.handlePopState();
    guard.handlePopState();
    expect(confirm).toHaveBeenCalledTimes(1);

    answer(true);
    await settle();
    expect(calls).toEqual([]);
  });

  it("fragment 导航的 popstate（URL 已变）：不确认、不消费哨兵、不动历史", async () => {
    const { calls, history, navigateTo, backToSentinel } = fakeHistory();
    const { confirm } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    calls.length = 0;

    navigateTo("http://x/#/writing");
    guard.handlePopState();
    await settle();

    expect(confirm).not.toHaveBeenCalled();
    expect(calls).toEqual([]);

    backToSentinel();
    guard.handlePopState();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("在途期间又退一格（URL 已变）：仍记 stale，确认落地后不再 back", async () => {
    const { calls, history, navigateTo } = fakeHistory();
    const { confirm, answer } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    calls.length = 0;

    guard.handlePopState();
    navigateTo("http://x/#/previous");
    guard.handlePopState();
    answer(true);
    await settle();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
  });

  it("在途期间再按后退 + 取消：仍复位哨兵（取消路径不受 stale 影响）", async () => {
    const { calls, history } = fakeHistory();
    const { confirm, answer } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    calls.length = 0;

    guard.handlePopState();
    guard.handlePopState();
    answer(false);
    await settle();

    expect(calls).toEqual(["push"]);
  });
});

describe("撤离哨兵", () => {
  it("变干净且仍站在哨兵上：退一条撤掉它，回声被吞", async () => {
    const { calls, history } = fakeHistory();
    const { confirm } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    guard.setDirty(false);

    expect(calls).toEqual(["push", "back"]);
    guard.handlePopState();
    await settle();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("变干净但已离开哨兵（期间有新导航压栈）：不动历史", () => {
    const { calls, history, leaveSentinel } = fakeHistory();
    const guard = createBackGuard(history, vi.fn(async () => true));
    guard.setDirty(true);
    leaveSentinel();

    guard.setDirty(false);
    expect(calls).toEqual(["push"]);
  });

  it("重新挂哨兵时清掉残留的抑制标志（上一条哨兵没等到回声）", async () => {
    const { calls, history } = fakeHistory();
    const { confirm, answer } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    guard.handlePopState();
    answer(true);
    await settle();
    expect(calls).toEqual(["push", "back"]);

    guard.setDirty(false);
    guard.setDirty(true);
    expect(calls).toEqual(["push", "back", "push"]);

    guard.handlePopState();
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

describe("卸载", () => {
  it("reset 后 popstate 不再弹框、不再动历史；在途确认落地后也不动", async () => {
    const { calls, history } = fakeHistory();
    const { confirm, answer } = pendingConfirm();
    const guard = createBackGuard(history, confirm);
    guard.setDirty(true);
    guard.handlePopState();

    guard.reset();
    answer(true);
    await settle();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["push"]);
  });

  it("reset 之后 setDirty(true) 不会重挂哨兵（disposed 语义）", () => {
    const { calls, history } = fakeHistory();
    const guard = createBackGuard(history, vi.fn(async () => true));
    guard.setDirty(true);
    guard.reset();
    calls.length = 0;

    guard.setDirty(true);
    guard.setDirty(false);
    expect(calls).toEqual([]);
  });

  it("reset 时仍站在哨兵上：退一条撤掉（事件监听已移除，URL 不变）", () => {
    const { calls, history } = fakeHistory();
    const guard = createBackGuard(history, vi.fn(async () => true));
    guard.setDirty(true);

    guard.reset();
    expect(calls).toEqual(["push", "back"]);
  });
});