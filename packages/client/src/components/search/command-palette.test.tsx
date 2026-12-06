// 命令面板正文的 SSR 渲染走查（仓内无 jsdom：react-dom/server 直渲染纯展示体）。
// 覆盖：空查询引导 / 三组标题与行 / 类型徽标 / 片段 / 「共 N 条」/ 错误行 + 重试 / 检索中 / 无命中 / 页脚提示 / 选中面。
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { CommandPaletteBody, type CommandPaletteBodyProps } from "./command-palette";
import { buildPaletteRows } from "../../lib/command-palette";

const ROWS = buildPaletteRows({
  structure: [{ id: "vol-1", type: "volume", title: "第一卷 山门", field: "title", path: ["vol-1"] }],
  chapters: [{ chapterId: "ch-1", title: "初入宗门", chapterNumber: 3, snippet: "…林轩推开门…" }],
  entities: [{ type: "character", id: "char-1", name: "林轩" }],
});

const TOTALS = { structure: 12, chapter: 1, entity: 1 };

/** 去掉 SSR 的文本节点注释分隔符（`共 <!-- -->12<!-- --> 条`），按用户可见文本断言 */
function plain(html: string): string {
  return html.replace(/<!--.*?-->/g, "");
}

function render(overrides: Partial<CommandPaletteBodyProps> = {}): string {
  return renderToString(
    <CommandPaletteBody
      query="林轩"
      onQueryChange={() => {}}
      rows={ROWS}
      selected={0}
      onSelect={() => {}}
      onMove={() => {}}
      onActivate={() => {}}
      totals={TOTALS}
      loading={false}
      error={null}
      onRetry={() => {}}
      {...overrides}
    />,
  );
}

describe("CommandPaletteBody", () => {
  it("空查询只给一句引导，不渲染任何分组", () => {
    const html = render({ query: "" });
    expect(html).toContain("输入关键词");
    expect(html).not.toContain("<section");
  });

  it("三组标题 + 行内容（label / detail / 类型徽标）", () => {
    const html = render();
    expect(html).toContain("结构");
    expect(html).toContain("正文");
    expect(html).toContain("创作要素");
    expect(html).toContain("第一卷 山门");
    expect(html).toContain("第3章 初入宗门");
    expect(html).toContain("…林轩推开门…");
    expect(html).toContain("林轩");
    expect(html).toContain("卷");
    expect(html).toContain("人物");
  });

  it("超出每组上限时显示「共 N 条」（结构组 12 条 → 只渲染 1 条也给）", () => {
    expect(plain(render())).toContain("共 12 条");
  });

  it("选中项 = 灰面（bg-accent），其余行 hover 面", () => {
    const html = render({ selected: 0 });
    expect(html).toContain("bg-accent");
    expect(html).toContain("hover:bg-muted");
  });

  it("请求失败：错误行 + 重试，结构组照常渲染（不砸掉本地组）", () => {
    const html = render({ error: "网络错误", totals: { structure: 12, chapter: 0, entity: 0 } });
    expect(html).toContain("检索失败");
    expect(html).toContain("网络错误");
    // antd 会给「两个汉字」的按钮插入一个空格（重 试）
    expect(plain(html)).toMatch(/重\s*试/);
    expect(html).toContain("第一卷 山门");
  });

  it("检索中 / 无命中 / 页脚提示", () => {
    expect(render({ loading: true, rows: [], totals: { structure: 0, chapter: 0, entity: 0 } })).toContain("检索中");
    expect(render({ rows: [], totals: { structure: 0, chapter: 0, entity: 0 } })).toContain("没有命中");
    expect(render()).toContain("↑↓ 选择 · Enter 打开 · Esc 关闭");
  });
});
