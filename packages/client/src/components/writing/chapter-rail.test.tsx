// 写作页卷章导航栏 SSR 走查（2026-11）：仓内无 jsdom/@testing-library（既有纪律：不引新依赖），
// 用 react-dom/server renderToString 直渲染富数据（组件是纯展示的，无 api/store 依赖）。
// 契约 = docs/ui/DESIGN.md `writing-page`：卷行 N章 / 章行字数（0 不显示）/ 根级章顶层 /
// 0 章卷 / 选中 aria-current / 折叠箭头；以及否定契约（无结构编辑、无宽度手柄 / 收起态状态），
// 面板开关 = `leading` / `onToggleDetail` 由页面按外端锚定传入。
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import type {
  OutlineChapter,
  OutlineTree,
  OutlineVolume,
} from "@whispering233/ai-editor-shared";
import type { ExpectedHookItem, WrittenUnresolvedHookItem } from "../../lib/api";
import { buildWritingRailRows } from "../../lib/writing";
import { ChapterRail, type ChapterRailProps } from "./chapter-rail";
import { PanelToggleButton } from "../ui/panel-toggle-button";

const chapter = (id: string, title: string, textLength?: number): OutlineChapter => ({
  id,
  type: "chapter",
  title,
  updatedAt: "t",
  ...(textLength === undefined ? {} : { metadata: { textLength } }),
});

const volume = (id: string, title: string, children: OutlineChapter[]): OutlineVolume => ({
  id,
  type: "volume",
  title,
  updatedAt: "t",
  children,
});

function tree(children: OutlineTree["children"]): OutlineTree {
  return { id: "root", type: "root", schemaVersion: 1, children };
}

/** 卷1（ch-1 有字数、ch-2 无字数）+ 存量根级章 ch-3 + 卷2（ch-4） */
const ROWS = buildWritingRailRows(
  tree([
    volume("vol-1", "第一卷", [
      chapter("ch-1", "雪夜出走", 1200),
      chapter("ch-2", "旧盟友", 0),
    ]),
    chapter("ch-3", "根级旧章"),
    volume("vol-2", "第二卷", [chapter("ch-4", "入城", 500)]),
  ]),
);

function render(overrides: Partial<ChapterRailProps> = {}): string {
  return renderToString(
    <ChapterRail
      rows={ROWS}
      selectedId={null}
      collapsed={new Set()}
      onToggleVolume={() => {}}
      {...overrides}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

/** 取某章行 <a> 开标签（属性顺序：data-chapter-id 在 href / aria-current 之前） */
function chapterTag(html: string, id: string): string {
  return (
    new RegExp(`<a[^>]*data-chapter-id="${id}"[^>]*>`).exec(html)?.[0] ?? ""
  );
}

describe("ChapterRail · 几何与行内容", () => {
  it("宽度由 width prop 决定（仅传入时内联）+ 自带右边线 + PanelHeader「卷章」；行区独立滚动", () => {
    const html = render({ width: 240 });
    expect(html).toContain("width:240px");
    // 桌面展开态分栏线归本栏（DESIGN.md §Layout「分栏边线单所有权」）；手柄不画线
    expect(html).toContain("border-r border-border");
    // 子栏页头 = PanelHeader（标题行 40 + 元信息行 24 + 1px 分割线），不再自绘 40px 行 + border-b
    expect(html).toContain(">卷章<");
    expect(html).toContain("truncate text-base font-semibold");
    expect(html).toContain("flex h-10 min-w-0 items-center gap-2");
    expect(html).toContain("flex h-6 min-w-0 items-center gap-2");
    expect(html).toContain("h-px w-full shrink-0 bg-border");
    // 行区紧随分割线（header 无 mb）；横向内距在两行包装上，分割线是 header 直接子节点（全幅）
    expect(html).toContain('<header class="flex shrink-0 flex-col mb-0">');
    expect(html).toContain('<div class="flex flex-col px-3">');
    expect(html).toContain(
      '</div></div><div class="h-px w-full shrink-0 bg-border"></div></header>',
    );
    expect(html).toContain("overflow-y-auto");
    // 不传 width：不写内联宽（窄屏全宽走 className，同属性后者胜）
    expect(render()).not.toContain("width:240px");
  });

  it("窄屏覆盖类 `w-full border-r-0`：twMerge 抹掉自带右边线（不留第二道线）", () => {
    const html = render({ className: "w-full border-r-0" });
    expect(html).toContain("w-full");
    expect(html).not.toContain("border-r border-border");
  });

  it("卷行：编号徽标 + 卷名 + N章（0 章也计数）", () => {
    const html = render();
    expect(html).toContain("第1卷");
    expect(html).toContain("第一卷");
    expect(html).toContain("2章");
    expect(html).toContain("第2卷");
    expect(html).toContain("1章");
  });

  it("章行：编号徽标 + 章名 + 字数（textLength > 0 才渲染）", () => {
    const html = render();
    expect(html).toContain("第1章");
    expect(html).toContain("雪夜出走");
    expect(html).toContain("1.2 千字");
    expect(html).toContain("500 字");
    expect(chapterTag(html, "ch-2")).not.toContain("字");
  });

  it("层级双档（DESIGN.md §Colors `type-badge`）：卷行徽标默认红褐、章行徽标软灰", () => {
    const html = render();
    // 4 个章行（含存量根级章 ch-3）/ 2 个卷行——`-soft` 是默认类的前缀，必须用负向前瞻分开数
    expect((html.match(/border-type-badge-border-soft/g) ?? []).length).toBe(4);
    expect((html.match(/border-type-badge-border(?!-)/g) ?? []).length).toBe(2);
  });

  it("存量根级章在顶层就地显示（卷1 章之后、卷2 之前）", () => {
    const html = render();
    expect(html.indexOf("根级旧章")).toBeGreaterThan(html.indexOf("旧盟友"));
    expect(html.indexOf("根级旧章")).toBeLessThan(html.indexOf("第二卷"));
    // 章号跨卷连续（展示口径）
    expect(html).toContain("第3章");
  });

  it("0 章卷保留卷行（0章）、同几何空占位、不画可点折叠箭头", () => {
    const rows = buildWritingRailRows(tree([volume("vol-empty", "空卷", [])]));
    const html = render({ rows });
    expect(html).toContain("空卷");
    expect(html).toContain("0章");
    // 不画可点折叠箭头：按可访问名断言（搜索框的 allowClear 自带一个 <button>，不能再用「整页无 button」）
    expect(html).not.toContain('aria-label="折叠"');
    expect(html).not.toContain('aria-label="展开"');
  });

  it("搜索行常驻：输入框与占位文案（定位型，不隐藏任何行）", () => {
    const html = render({});
    expect(html).toContain("搜索卷章…");
    expect(html).toContain('aria-label="搜索卷章"');
  });
});

describe("ChapterRail · 选中与折叠", () => {
  it("选中章 = bg-accent + aria-current=page；其他行不带 aria-current", () => {
    const html = render({ selectedId: "ch-2" });
    expect(chapterTag(html, "ch-2")).toContain("bg-accent");
    expect(chapterTag(html, "ch-2")).toContain('aria-current="page"');
    expect(chapterTag(html, "ch-1")).not.toContain("aria-current");
    expect(chapterTag(html, "ch-1")).toContain("hover:bg-muted");
  });

  it("展开 = RightOutlined + rotate-90；折叠 = 去掉旋转并隐藏该卷章行", () => {
    const rows = buildWritingRailRows(
      tree([volume("vol-1", "第一卷", [chapter("ch-1", "雪夜出走"), chapter("ch-2", "旧盟友")])]),
    );
    const expanded = render({ rows });
    expect(expanded).toContain('aria-label="折叠「第一卷」"');
    expect(expanded).toContain('aria-expanded="true"');
    expect(expanded).toContain("rotate-90");

    const collapsed = render({ rows, collapsed: new Set(["vol-1"]) });
    expect(collapsed).toContain('aria-label="展开「第一卷」"');
    expect(collapsed).toContain('aria-expanded="false"');
    expect(collapsed).not.toContain("rotate-90");
    expect(collapsed).not.toContain("雪夜出走");
    expect(collapsed).not.toContain("旧盟友");
  });

  it("空树 = 居中一句「还没有章节」（不给新建入口）；加载中 = 骨架", () => {
    const empty = render({ rows: [] });
    expect(empty).toContain("还没有章节");
    expect(empty).not.toContain("去大纲");

    const loading = render({ rows: [], loading: true });
    expect(loading).toContain("animate-pulse");
    expect(loading).not.toContain("还没有章节");
  });

  it("错误态：错误文案 + 重试按钮（窄屏目录页的挂载点）", () => {
    const html = render({ rows: [], error: "大纲加载失败，章节目录暂不可用", onRetry: () => {} });
    expect(html).toContain("大纲加载失败");
    expect(html).toMatch(/重\s*试/);
    expect(html).not.toContain("还没有章节");
  });
});

describe("ChapterRail · 否定契约（rail 不是第二个大纲页）", () => {
  it("无新建 / 改名 / 删除 / 写正文入口、无结构拖拽；手柄由页面作兄弟渲染，rail 自身不含手柄", () => {
    const html = render();
    expect(html).not.toContain("新建");
    expect(html).not.toContain("改名");
    expect(html).not.toContain("删除");
    expect(html).not.toContain("写正文");
    expect(html).not.toContain('aria-label="调整卷章导航栏宽度"');
    expect(html).not.toContain('role="separator"');
    expect(html).not.toContain("draggable");
  });

  it("面板开关走 `leading`：传入即渲染在标题行最左（承载开关时内距 `px-6`）", () => {
    const html = render({
      leading: (
        <PanelToggleButton
          side="left"
          collapsed={false}
          label="卷章导航栏"
          onToggle={() => {}}
        />
      ),
    });
    expect(html).toContain('aria-label="收起卷章导航栏"');
    expect(html).toContain('aria-expanded="true"');
    // 位置 = 标题行最左（在「卷章」标题之前）
    expect(html.indexOf('aria-label="收起卷章导航栏"')).toBeLessThan(html.indexOf(">卷章<"));
    // 承载开关时横向内距 = px-6（与详情页头同内距，钮点击前后 x 不变）
    expect(html).toContain('<div class="flex flex-col px-6">');
    expect(html).not.toContain("ant-btn-circle");
  });

  it("不传 leading / 窄屏（全宽覆盖类）：不渲染任何面板开关", () => {
    for (const html of [render(), render({ className: "w-full border-r-0" })]) {
      expect(html).not.toContain('aria-label="收起卷章导航栏"');
      expect(html).not.toContain('aria-label="展开卷章导航栏"');
    }
  });
});

describe("ChapterRail · 本章待回收伏笔", () => {
  const HOOKS: ExpectedHookItem[] = [
    { id: "hook-1", name: "断剑来历", status: "planted" },
    { id: "hook-2", name: "旧盟友背叛", status: "progressing" },
  ];
  const withHooks = (overrides: Partial<ChapterRailProps> = {}): string =>
    render({
      selectedId: "ch-2",
      expectedHooks: HOOKS,
      onToggleExpected: () => {},
      ...overrides,
    });

  it("空命中：整块不渲染（无折叠头、无条目链接）", () => {
    const html = render({ selectedId: "ch-2" });
    expect(html).not.toContain("本章待回收");
    expect(html).not.toContain("#/hooks/");
  });

  it("有命中：折叠头带条数 + 条目 = 伏笔名 + 状态下标 + 跳 `#/hooks/:id`", () => {
    const html = withHooks();
    expect(html).toContain("本章待回收 · 2");
    expect(html).toContain("断剑来历");
    expect(html).toContain("已埋设");
    expect(html).toContain("推进中");
    expect(html).toContain('href="#/hooks/hook-1"');
    // 折叠头是我们自己的 button（键盘可达），不是 div onClick
    expect(html).toContain('aria-expanded="true"');
  });

  it("条目行缩进走同一条占位链（不手写 pl-* 像素）", () => {
    const html = withHooks();
    expect(html).toContain('<span class="-ml-2 w-6 shrink-0" aria-hidden="true"></span>');
    expect(html).not.toContain("pl-8");
  });

  it("折叠态：只留折叠头，条目与链接不渲染", () => {
    const html = withHooks({ expectedCollapsed: true });
    expect(html).toContain("本章待回收 · 2");
    expect(html).not.toContain("#/hooks/hook-1");
    expect(html).toContain('aria-expanded="false"');
  });

  it("紧跟当前章行之后（不是 rail 尾部）；无选中章时不渲染", () => {
    const html = withHooks();
    expect(html.indexOf("旧盟友")).toBeLessThan(html.indexOf("本章待回收"));
    expect(html.indexOf("本章待回收")).toBeLessThan(html.indexOf("第二卷"));
    expect(render({ selectedId: null, expectedHooks: HOOKS, onToggleExpected: () => {} })).not.toContain(
      "本章待回收",
    );
  });
});

describe("ChapterRail · 已写未回收", () => {
  const WRITTEN: WrittenUnresolvedHookItem[] = [
    {
      id: "hook-1",
      name: "断剑来历",
      status: "planted",
      expectedResolveNodeId: "ch-2",
      expectedResolveChapterNumber: 2,
      expectedResolveChapterTitle: "旧盟友",
    },
    {
      id: "hook-3",
      name: "无名信",
      status: "progressing",
      expectedResolveNodeId: "ch-2",
      expectedResolveChapterNumber: 2,
      expectedResolveChapterTitle: "旧盟友",
    },
  ];
  const withWritten = (overrides: Partial<ChapterRailProps> = {}): string =>
    render({ selectedId: "ch-2", writtenUnresolved: WRITTEN, ...overrides });

  it("无命中：整行不渲染（没有一行点开是空的入口）", () => {
    const html = render({ selectedId: "ch-2" });
    expect(html).not.toContain("已写未回收");
    expect(html).not.toContain('href="#/hooks"');
  });

  it("有命中：一行计数 + 跳 `#/hooks`（普通链接，不是 div onClick）", () => {
    const html = withWritten();
    expect(html).toContain("已写未回收 · 2");
    expect(html).toContain('href="#/hooks"');
  });

  it("紧跟当前章行之后、与「本章待回收」块相邻；无选中章时不渲染", () => {
    const html = withWritten({
      expectedHooks: [{ id: "hook-9", name: "旧盟友背叛", status: "progressing" }],
      onToggleExpected: () => {},
    });
    expect(html.indexOf("旧盟友背叛")).toBeLessThan(html.indexOf("已写未回收"));
    expect(html.indexOf("已写未回收")).toBeLessThan(html.indexOf("第二卷"));
    expect(render({ selectedId: null, writtenUnresolved: WRITTEN })).not.toContain("已写未回收");
  });
});

describe("ChapterRail · 今日目标元信息行", () => {
  // 四种不渲染情形（目标关闭 / 未打开项目 / 拉取失败 / 无数据）在页面侧都派生成 `meta = undefined`
  it("不传 meta → 元信息行保持 24px 空带（不留假占位）", () => {
    expect(render()).toContain('<div class="flex h-6 min-w-0 items-center gap-2"></div>');
  });

  it("传 meta → 落在同一个 24px 行（不另起一行；页头仍是 标题 40 → 元信息 24 → 分割线）", () => {
    const html = render({
      meta: (
        <span className="min-w-0 truncate text-xs tabular-nums">
          今日 1,234 / 1,000 字 · 连续 3 天
        </span>
      ),
    });
    expect(html).toContain("今日 1,234 / 1,000 字 · 连续 3 天");
    expect(html).toContain("flex h-6 min-w-0 items-center gap-2");
    expect(html).not.toContain('<div class="flex h-6 min-w-0 items-center gap-2"></div>');
    expect(html.indexOf("h-10")).toBeLessThan(html.indexOf("h-6"));
    expect(html.indexOf("h-6")).toBeLessThan(html.indexOf("h-px"));
  });
});
