import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "./ui";
import { useWritingSessionStore } from "./writing-session";

const store = useWritingSessionStore;

beforeEach(() => {
  store.setState({
    projectId: null,
    chars: 0,
    typingMs: 0,
    lastEditAt: null,
    visible: false,
    dismissed: false,
    hasAutoOpened: false,
    saveVersion: 0,
    hudEnabled: true,
  });
});

describe("悬浮面板开关", () => {
  it("关闭：收起面板、记录本次不再自动弹，recordDelta 不自动开", () => {
    store.getState().setHudEnabled(false);
    expect(store.getState()).toMatchObject({
      hudEnabled: false,
      visible: false,
      dismissed: true,
      hasAutoOpened: true,
    });
    store.getState().recordDelta("book-a", 10, 1_000);
    expect(store.getState().visible).toBe(false);
  });

  it("重开：入口恢复、重置自动弹许可，但不立刻弹出", () => {
    store.getState().setHudEnabled(false);
    store.getState().setHudEnabled(true);
    expect(store.getState()).toMatchObject({
      hudEnabled: true,
      visible: false,
      dismissed: false,
      hasAutoOpened: false,
    });
  });

  it("换书不重置开关（全局偏好）", () => {
    store.getState().setHudEnabled(false);
    store.getState().syncProject("book-b");
    expect(store.getState().hudEnabled).toBe(false);
  });
});

describe("recordSave", () => {
  it("每次保存递增，换书归零", () => {
    store.getState().syncProject("book-a");
    store.getState().recordSave();
    store.getState().recordSave();
    expect(store.getState().saveVersion).toBe(2);
    store.getState().syncProject("book-b");
    expect(store.getState().saveVersion).toBe(0);
  });
});

describe("recordDelta", () => {
  it("首次正增量自动打开（每个会话只自动弹一次）", () => {
    store.getState().recordDelta("book-a", 10, 1_000);
    expect(store.getState().visible).toBe(true);
    expect(store.getState().hasAutoOpened).toBe(true);
    expect(store.getState().chars).toBe(10);
  });

  it("负增量不扣字数、不自动打开，但仍推进最后变更时刻", () => {
    store.getState().syncProject("book-a");
    store.getState().recordDelta("book-a", -20, 1_000);
    const state = store.getState();
    expect(state.chars).toBe(0);
    expect(state.visible).toBe(false);
    expect(state.lastEditAt).toBe(1_000);
  });

  it("项目变化先归零（不显示旧书数字），且新书重新允许自动弹", () => {
    store.getState().recordDelta("book-a", 100, 1_000);
    store.getState().dismiss();
    store.getState().recordDelta("book-b", 5, 2_000);
    const state = store.getState();
    expect(state.projectId).toBe("book-b");
    expect(state.chars).toBe(5);
    expect(state.visible).toBe(true);
    expect(state.dismissed).toBe(false);
  });
});

describe("syncProject", () => {
  it("换书立即归零并隐藏（不等下一次增量）", () => {
    store.getState().recordDelta("book-a", 500, 1_000);
    store.getState().syncProject("book-b");
    const state = store.getState();
    expect(state.projectId).toBe("book-b");
    expect(state.chars).toBe(0);
    expect(state.typingMs).toBe(0);
    expect(state.lastEditAt).toBeNull();
    expect(state.visible).toBe(false);
    expect(state.hasAutoOpened).toBe(false);
  });

  it("相同项目不动（不闪面板、不清累计）", () => {
    store.getState().recordDelta("book-a", 500, 1_000);
    store.getState().syncProject("book-a");
    expect(store.getState().chars).toBe(500);
    expect(store.getState().visible).toBe(true);
  });

  it("关闭项目（null）归零", () => {
    store.getState().recordDelta("book-a", 500, 1_000);
    store.getState().syncProject(null);
    expect(store.getState().chars).toBe(0);
    expect(store.getState().visible).toBe(false);
  });
});

describe("关闭 / 重开", () => {
  it("点 X 后本次不再自动弹，追踪继续；重开显示累计", () => {
    store.getState().recordDelta("book-a", 100, 1_000);
    store.getState().dismiss();
    expect(store.getState().visible).toBe(false);
    expect(store.getState().dismissed).toBe(true);

    store.getState().recordDelta("book-a", 50, 2_000);
    expect(store.getState().visible).toBe(false);
    expect(store.getState().chars).toBe(150);

    store.getState().open();
    expect(store.getState().visible).toBe(true);
    expect(store.getState().chars).toBe(150);
  });

  it("用户主动重开不撤销 dismissed（下次关掉仍不自动弹）", () => {
    store.getState().recordDelta("book-a", 100, 1_000);
    store.getState().dismiss();
    store.getState().open();
    store.getState().recordDelta("book-a", 10, 2_000);
    expect(store.getState().visible).toBe(true);
    store.getState().dismiss();
    store.getState().recordDelta("book-a", 10, 3_000);
    expect(store.getState().visible).toBe(false);
  });
});

beforeEach(() => {
  useUiStore.setState({ currentFocus: null, focusMode: false, chatOpenRequest: 0 });
});

describe("ui store currentFocus", () => {
  it("初始为 null（无焦点语义）", () => {
    expect(useUiStore.getState().currentFocus).toBeNull();
  });

  it("setCurrentFocus 上报页面焦点（实体上下文）", () => {
    useUiStore.getState().setCurrentFocus({ focus_entity_type: "character", focus_entity_id: "char-1" });
    expect(useUiStore.getState().currentFocus).toEqual({ focus_entity_type: "character", focus_entity_id: "char-1" });
  });

  it("setCurrentFocus 支持大纲节点焦点（focus_node_id）", () => {
    useUiStore.getState().setCurrentFocus({ focus_node_id: "sc-42" });
    expect(useUiStore.getState().currentFocus).toEqual({ focus_node_id: "sc-42" });
  });

  it("clearCurrentFocus 清空（路由切换时 MainPanel useLayoutEffect 调用）", () => {
    useUiStore.getState().setCurrentFocus({ focus_entity_id: "loc-9", focus_entity_type: "location" });
    useUiStore.getState().clearCurrentFocus();
    expect(useUiStore.getState().currentFocus).toBeNull();
  });
});

describe("ui store focusMode（专注模式：瞬态标志，刷新即回常规布局）", () => {
  it("初始 false；setFocusMode 开 / 关", () => {
    expect(useUiStore.getState().focusMode).toBe(false);
    useUiStore.getState().setFocusMode(true);
    expect(useUiStore.getState().focusMode).toBe(true);
    useUiStore.getState().setFocusMode(false);
    expect(useUiStore.getState().focusMode).toBe(false);
  });
});

describe("ui store requestOpenChat（打开右栏的一次性请求）", () => {
  it("每次调用递增序号；不直接打开/关闭任何面板状态", () => {
    expect(useUiStore.getState().chatOpenRequest).toBe(0);
    useUiStore.getState().requestOpenChat();
    useUiStore.getState().requestOpenChat();
    expect(useUiStore.getState().chatOpenRequest).toBe(2);
  });
});
