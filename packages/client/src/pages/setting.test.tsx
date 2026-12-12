import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingWorkbench from "./SettingWorkbench";
import EntityDetail from "./EntityDetail";

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("../hooks/use-media-query", () => ({
  useMediaQuery: () => media.desktop,
}));

const railHook = vi.hoisted(() => ({ detailCollapsed: false, collapsed: false }));
vi.mock("../hooks/use-setting-rail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../hooks/use-setting-rail")>();
  return {
    ...actual,
    useSettingRail: () => ({
      layout: { width: null, collapsed: railHook.collapsed, detailCollapsed: railHook.detailCollapsed },
      resizing: false,
      railRef: null,
      startResize: () => {},
      moveResize: () => {},
      endResize: () => {},
      toggleCollapse: () => {},
      toggleDetail: () => {},
    }),
  };
});

function render(id?: string): string {
  return renderToString(<SettingWorkbench id={id} />).replace(/<!--[^>]*-->/g, "");
}

beforeEach(() => {
  media.desktop = true;
  railHook.detailCollapsed = false;
  railHook.collapsed = false;
  vi.stubGlobal("window", {
    localStorage: { getItem: () => null, setItem: () => {} },
  });
});

afterEach(() => {
  media.desktop = true;
  railHook.detailCollapsed = false;
  railHook.collapsed = false;
  vi.unstubAllGlobals();
});

describe("设定页：桌面分栏", () => {
  it("`#/setting`：rail header 图标组在、详情列空态、不渲染详情内容", () => {
    const html = render();
    expect(html).toContain('aria-label="设定树"');
    expect(html).toContain('aria-label="全部折叠"');
    expect(html).toContain("anticon-minus-square");
    expect(html).toContain('aria-label="新建设定"');
    const collapseIdx = html.indexOf('aria-label="全部折叠"');
    const createIdx = html.indexOf('aria-label="新建设定"');
    expect(collapseIdx).toBeGreaterThan(-1);
    expect(collapseIdx).toBeLessThan(createIdx);
    expect(html.indexOf('aria-label="收起设定树"')).toBeLessThan(html.indexOf(">设定<"));
    expect(html).toContain('aria-label="收起右侧详情"');
    expect(html.indexOf('aria-label="收起右侧详情"')).toBeGreaterThan(
      html.indexOf(">详情<"),
    );
    expect(html).not.toContain('href="#/setting"');
    expect(html).toContain(">详情<");
    expect(html).toContain("-mx-6");
    expect(html).toContain("从左侧选择一个设定查看详情");
    expect(html).not.toContain("移入回收站");
    expect(html).not.toContain(">保存<");
  });

  it("`#/setting/:id`：右列挂详情（初态骨架），rail 不出现空态", () => {
    const html = render("s-1");
    expect(html).not.toContain("从左侧选择一个设定查看详情");
    expect(html).toContain("animate-pulse");
    expect(html).toContain("移入回收站");
    expect(html).toContain('aria-label="设定树"');
    expect(html).toContain('aria-label="新建设定"');
    expect(html).toContain('aria-label="收起设定树"');
  });
});

describe("设定页：详情紧凑页头（compact）", () => {
  it("页头 = PanelHeader：保存 / 移入回收站均为图标按钮（aria-label + 图标）", () => {
    const html = render("s-1");
    expect(html).toContain('aria-label="保存"');
    expect(html).toContain("anticon-save");
    expect(html).toContain('aria-label="移入回收站"');
    expect(html).toContain("anticon-delete");
    expect(html).not.toContain("保 存");
    expect(html).not.toContain(">移入回收站<");
    expect(html).toContain("truncate text-base font-semibold");
  });

  it("非 compact（地点等普通中栏页）保持 PageHeader 文字按钮", () => {
    const html = renderToString(<EntityDetail type="location" id="loc-1" />).replace(
      /<!--[^>]*-->/g,
      "",
    );
    expect(html).toContain("保 存");
    expect(html).toContain(">移入回收站<");
    expect(html).not.toContain('aria-label="保存"');
  });
});

describe("设定页：右侧详情收起（卡 4）", () => {
  it("桌面收起态：不渲染详情列（无「移入回收站」）、rail 全宽、「展开右侧详情」按钮在", () => {
    railHook.detailCollapsed = true;
    const html = render("s-1");
    expect(html).not.toContain("移入回收站");
    expect(html).not.toContain("min-w-0 flex-1 flex-col p-6");
    expect(html).not.toContain('aria-label="调整设定树宽度"');
    expect(html).toContain('aria-label="设定树"');
    expect(html).toContain("w-full border-r-0");
    expect(html).toContain('aria-label="展开右侧详情"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("收起右侧详情");
    expect(html.indexOf('aria-label="展开右侧详情"')).toBeGreaterThan(
      html.indexOf(">设定<"),
    );
  });

  it("同一 URL 切回展开态：详情重新出现（URL 选中保留）", () => {
    railHook.detailCollapsed = false;
    const html = render("s-1");
    expect(html).toContain("移入回收站");
    expect(html).toContain('aria-label="收起右侧详情"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).not.toContain("展开右侧详情");
    expect(html.indexOf('aria-label="收起右侧详情"')).toBeGreaterThan(
      html.indexOf('aria-label="移入回收站"'),
    );
  });

  it("左栏收起态：rail 不渲染、左钮在详情页头 leading、右钮隐藏", () => {
    railHook.collapsed = true;
    const html = render("s-1");
    expect(html).not.toContain('aria-label="设定树"');
    expect(html).toContain('aria-label="展开设定树"');
    expect(html).not.toContain('aria-label="收起设定树"');
    expect(html).not.toContain('aria-label="收起右侧详情"');
    expect(html).not.toContain('aria-label="展开右侧详情"');
    expect(html.indexOf('aria-label="展开设定树"')).toBeLessThan(html.indexOf(">…<"));
  });

  it("窄屏：不渲染详情收起 / 展开按钮（忽略持久化的收起态）", () => {
    media.desktop = false;
    railHook.detailCollapsed = true;
    const html = render("s-1");
    expect(html).not.toContain("收起右侧详情");
    expect(html).not.toContain("展开右侧详情");
    expect(html).toContain("移入回收站");
    expect(html).toContain('href="#/setting"');
  });
});

describe("设定页：窄屏两级互斥", () => {
  it("`#/setting/:id`：无 rail，顶部「设定树」返回条 + 详情全宽", () => {
    media.desktop = false;
    const html = render("s-1");
    expect(html).not.toContain('aria-label="设定树"');
    expect(html).not.toContain('aria-label="新建设定"');
    expect(html).toContain('href="#/setting"');
    expect(html).toContain("设定树");
    expect(html).toContain("移入回收站");
    expect(html).not.toContain("收起设定树");
  });

  it("`#/setting`：rail 全宽、无返回条、无详情列", () => {
    media.desktop = false;
    const html = render();
    expect(html).toContain('aria-label="设定树"');
    expect(html).toContain("w-full border-r-0");
    expect(html).not.toContain('href="#/setting"');
    expect(html).not.toContain("从左侧选择一个设定查看详情");
    expect(html).not.toContain("移入回收站");
  });
});
