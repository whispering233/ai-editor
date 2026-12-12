import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { PanelHeader } from "./panel-header";

function render(ui: React.ReactElement): string {
  return renderToString(ui).replace(/<!--[^>]*-->/g, "");
}

describe("PanelHeader · 几何（标题行 40 + 元信息行 24 + 分割线）", () => {
  it("标题行固定 40px，标题 = 16px / 600 单行截断（不换行、不是 PageTitle 的 20px）", () => {
    const html = render(<PanelHeader title="卷章" />);
    expect(html).toContain("flex h-10 min-w-0 items-center gap-2");
    expect(html).toContain("truncate text-base font-semibold");
    expect(html).toContain(">卷章<");
    expect(html).not.toContain("flex-wrap");
    expect(html).not.toContain("ant-typography");
  });

  it("元信息行恒渲染 24px（不传 meta 也留白）；带内容时原样放入同一行", () => {
    const empty = render(<PanelHeader title="卷章" />);
    expect(empty).toContain('<div class="flex h-6 min-w-0 items-center gap-2"></div>');

    const withMeta = render(<PanelHeader title="写作" meta={<span>1.2 千字</span>} />);
    expect(withMeta).toContain("flex h-6 min-w-0 items-center gap-2");
    expect(withMeta).toContain("<span>1.2 千字</span>");
  });

  it("分割线紧跟元信息行 = T+64；组件自带 mb-4 / shrink-0", () => {
    const html = render(<PanelHeader title="写作" />);
    expect(html).toContain("mb-4 flex shrink-0 flex-col");
    expect(html).toContain("h-px w-full shrink-0 bg-border");
    expect(html.indexOf("h-10")).toBeLessThan(html.indexOf("h-6"));
    expect(html.indexOf("h-6")).toBeLessThan(html.indexOf("h-px"));
  });

  it("横向内距只加在两行包装上：分割线是 header 的直接子节点（全幅横贯列宽）", () => {
    const html = render(<PanelHeader title="卷章" />);
    expect(html).toContain('<div class="flex flex-col px-3">');
    const headerTag = /<header[^>]*>/.exec(html)?.[0] ?? "";
    expect(headerTag).not.toContain("px-");
    expect(html).toContain(
      '</div></div><div class="h-px w-full shrink-0 bg-border"></div></header>',
    );
  });
});

describe("PanelHeader · leading / actions / className", () => {
  it("leading 在标题左、actions 在标题右，都留在 40px 标题行内", () => {
    const html = render(
      <PanelHeader
        title="写作"
        leading={<button type="button">收起</button>}
        actions={<button type="button">上一章</button>}
      />,
    );
    expect(html.indexOf("收起")).toBeLessThan(html.indexOf(">写作<"));
    expect(html.indexOf(">写作<")).toBeLessThan(html.indexOf("上一章"));
    expect(html.indexOf("h-10")).toBeLessThan(html.indexOf("上一章"));
    expect(html.indexOf("h-6")).toBeGreaterThan(html.indexOf("上一章"));
  });

  it("className 只放外边距：详情列 `-mx-6` + `insetClassName=\"px-6\"` 穿透内边距；rail 用 `mb-0`", () => {
    const detail = render(
      <PanelHeader title="正文" className="mb-4 -mx-6" insetClassName="px-6" />,
    );
    expect(detail).toContain("flex shrink-0 flex-col mb-4 -mx-6");
    expect(detail).toContain('<div class="flex flex-col px-6">');

    const rail = render(<PanelHeader title="卷章" className="mb-0" />);
    expect(rail).toContain('<header class="flex shrink-0 flex-col mb-0">');
    expect(rail).toContain('<div class="flex flex-col px-3">');
    expect(rail).not.toContain("mb-4");
  });
});
