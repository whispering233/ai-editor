import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MainToolbar } from "./MainToolbar";
import { ShellPanelToggles } from "./shell-panel-toggles";

function render({
  isDesktop = true,
  chatOpen = false,
  sidebarCollapsed = false,
  chatCollapsed = false,
}: {
  isDesktop?: boolean;
  chatOpen?: boolean;
  sidebarCollapsed?: boolean;
  chatCollapsed?: boolean;
} = {}): string {
  return renderToString(
    <MainToolbar
      chatOpen={chatOpen}
      onToggleChat={() => {}}
      isDesktop={isDesktop}
      sidebarCollapsed={sidebarCollapsed}
      chatCollapsed={chatCollapsed}
    />,
  );
}

describe("MainToolbar · 不承载项目信息", () => {
  const html = () => render();

  it("无项目名 / 阅读进度 / 语言（信息已归左栏书名按钮、概览页与大纲页）", () => {
    const out = html();
    expect(out).not.toContain("阅读进度");
    expect(out).not.toContain("未设置");
    expect(out).not.toContain("语言:");
    expect(out).not.toContain("书架");
    expect(out).not.toContain("加载中");
  });

  it("无任何链接与品牌标记（`#/overview` / `#/outline` / AppMark 的 64 视图网格都不在）", () => {
    const out = html();
    expect(out).not.toContain("<a");
    expect(out).not.toContain("#/overview");
    expect(out).not.toContain("#/outline");
    expect(out).not.toContain('viewBox="0 0 64 64"');
  });
});

describe("MainToolbar · 桌面态（isDesktop = true）", () => {
  const html = () => render();

  it("只剩一枚按钮 = 刷新（整栏开关已迁到视口顶带两角）", () => {
    const out = html();
    expect(out.match(/<button/g)).toHaveLength(1);
    expect(out).toContain('aria-label="刷新数据"');
    expect(out).toContain('title="刷新数据"');
  });

  it("无任何面板图形与 `aria-expanded`（整栏开关不在这里）", () => {
    const out = html();
    expect(out).not.toContain('viewBox="0 0 24 24"');
    expect(out).not.toContain("<rect");
    expect(out).not.toContain("aria-expanded");
    expect(out).not.toContain("收起左栏");
    expect(out).not.toContain("展开左栏");
    expect(out).not.toContain("收起右栏");
    expect(out).not.toContain("展开右栏");
  });

  it("桌面态不渲染小屏聊天开关（右栏是静态列，不是抽屉）", () => {
    const out = render();
    expect(out).not.toContain("打开聊天面板");
    expect(out).not.toContain("关闭聊天面板");
  });

  it("展开态：内距 `pl-4` / `pr-4`（`px-*` 不并存，避免同属性覆盖顺序问题）", () => {
    const out = html();
    expect(out).toContain("pl-4");
    expect(out).toContain("pr-4");
    expect(out).not.toContain("pl-12");
    expect(out).not.toContain("pr-12");
    expect(out).not.toContain("px-4");
  });

  it("收起态：左栏收起 → `pl-12`，右栏收起 → `pr-12`（各让出顶带开关的 48px 槽位）", () => {
    const left = render({ sidebarCollapsed: true });
    expect(left).toContain("pl-12");
    expect(left).not.toContain("pl-4");
    expect(left).toContain("pr-4");

    const right = render({ chatCollapsed: true });
    expect(right).toContain("pr-12");
    expect(right).not.toContain("pr-4");
    expect(right).toContain("pl-4");

    const both = render({ sidebarCollapsed: true, chatCollapsed: true });
    expect(both).toContain("pl-12");
    expect(both).toContain("pr-12");
  });
});

describe("MainToolbar · 窄屏（isDesktop = false）", () => {
  const html = () => render({ isDesktop: false });

  it("两枚按钮：刷新 + 聊天开关（右栏仍是抽屉，无整栏 toggle）", () => {
    const out = html();
    expect(out.match(/<button/g)).toHaveLength(2);
    expect(out).not.toContain("收起左栏");
    expect(out).not.toContain("展开左栏");
    expect(out).not.toContain("收起右栏");
    expect(out).not.toContain("展开右栏");
    expect(out).not.toContain("aria-expanded");
    expect(out).toContain('aria-label="刷新数据"');
    expect(out.indexOf('aria-label="刷新数据"')).toBeLessThan(
      out.indexOf('aria-label="打开聊天面板"'),
    );
  });

  it("面板图形（24 viewBox 的圆角矩形 + 竖线）一枚都不在", () => {
    const out = html();
    expect(out).not.toContain('viewBox="0 0 24 24"');
    expect(out).not.toContain("<rect");
  });

  it("窄屏没有顶带开关：收起标记即使为真也不让槽位（恒 `pl-4` / `pr-4`）", () => {
    const out = render({ isDesktop: false, sidebarCollapsed: true, chatCollapsed: true });
    expect(out).toContain("pl-4");
    expect(out).toContain("pr-4");
    expect(out).not.toContain("pl-12");
    expect(out).not.toContain("pr-12");
  });

  it("聊天开关的开关注入照旧（开 = 关聊天面板）", () => {
    expect(html()).toContain('aria-label="打开聊天面板"');
    expect(render({ isDesktop: false, chatOpen: true })).toContain('aria-label="关闭聊天面板"');
  });
});

function renderToggles({
  sidebarCollapsed = false,
  chatCollapsed = false,
}: {
  sidebarCollapsed?: boolean;
  chatCollapsed?: boolean;
} = {}): string {
  return renderToString(
    <ShellPanelToggles
      sidebarCollapsed={sidebarCollapsed}
      chatCollapsed={chatCollapsed}
      onToggleSidebar={() => {}}
      onToggleChat={() => {}}
    />,
  );
}

describe("ShellPanelToggles · 顶带两角", () => {
  it("两个绝对定位包装：左角 `left-4`、右角 `right-4`，同为 `top-3`", () => {
    const out = renderToggles();
    expect(out).toContain("absolute left-4 top-3");
    expect(out).toContain("absolute right-4 top-3");
    expect(out.match(/class="absolute /g)).toHaveLength(2);
  });

  it("两枚按钮，文案「左栏」/「右栏」，右角在左角之后", () => {
    const out = renderToggles();
    expect(out.match(/<button/g)).toHaveLength(2);
    expect(out.indexOf('aria-label="收起左栏"')).toBeGreaterThanOrEqual(0);
    expect(out.indexOf('aria-label="收起右栏"')).toBeGreaterThan(
      out.indexOf('aria-label="收起左栏"'),
    );
  });

  it("左钮竖线靠左、右钮竖线靠右（同一枚 24 viewBox 面板图形）", () => {
    const out = renderToggles();
    expect(out.match(/viewBox="0 0 24 24"/g)).toHaveLength(2);
    expect(out.match(/<rect /g)).toHaveLength(2);
    expect(out).toContain('d="M9 4 V20"');
    expect(out).toContain('d="M15 4 V20"');
  });

  it("展开态：`收起左栏` + `aria-expanded=\"true\"`（图标不换向）", () => {
    const out = renderToggles();
    expect(out).toContain('title="收起左栏"');
    expect(out).toContain('title="收起右栏"');
    expect(out.match(/aria-expanded="true"/g)).toHaveLength(2);
    expect(out).not.toContain('aria-expanded="false"');
  });

  it("收起态：文案与 `aria-expanded` 翻转", () => {
    const out = renderToggles({ sidebarCollapsed: true, chatCollapsed: true });
    expect(out).toContain('aria-label="展开左栏"');
    expect(out).toContain('aria-label="展开右栏"');
    expect(out).not.toContain("收起左栏");
    expect(out).not.toContain("收起右栏");
    expect(out.match(/aria-expanded="false"/g)).toHaveLength(2);
  });

  it("普通 icon-button 表皮：不是圆钮、不加选中面", () => {
    const out = renderToggles();
    expect(out).toContain("ant-btn");
    expect(out).not.toContain("ant-btn-circle");
    expect(out).not.toContain("ant-btn-primary");
  });
});
