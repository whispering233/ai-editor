import { describe, expect, it } from "vitest";
import { uniqueStrings } from "./suggestion-datalist";
import { renderToString } from "react-dom/server";
import { DIALOG_WIDTHS, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog";
import { SkeletonBlock } from "./skeleton-block";
import { SaveStatus, type SaveState } from "./save-status";
import { createElement } from "react";
import { TextDiff, type TextDiffProps } from "./text-diff";
import { TagChip, TypeChip } from "./tag-chip";
import { PanelToggleButton } from "./panel-toggle-button";
import { TextBlock } from "./text-block";
import { ErrorBanner } from "./error-banner";
import { PanelHeader } from "./panel-header";
import { SectionCard } from "./section-card";
import { EmptyState } from "./empty-state";

describe("Dialog（换芯 antd Modal）", () => {
  it("SSR 恒为空串：open=true / false 都不输出（记录事实，别在此补可见性断言）", () => {
    const render = (open: boolean) =>
      renderToString(
        <Dialog open={open} onOpenChange={() => {}}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>导入书籍</DialogTitle>
            </DialogHeader>
            <DialogFooter>内容</DialogFooter>
          </DialogContent>
        </Dialog>,
      );
    expect(render(false)).toBe("");
    expect(render(true)).toBe("");
  });

  it("宽度档位映射是单一来源（调用点只给档位名）", () => {
    expect(DIALOG_WIDTHS).toEqual({ sm: 384, md: 448, lg: 512, xl: 576, "2xl": 672 });
    expect(DIALOG_WIDTHS.md).toBe(448);
  });
});

function rowCount(html: string): number {
  return (html.match(/animate-pulse/g) ?? []).length;
}

describe("SkeletonBlock · 行数与壳串", () => {
  it("缺省 3 行", () => {
    expect(rowCount(renderToString(<SkeletonBlock />))).toBe(3);
  });

  it("`rows` 决定行数（现网只有 3 与 5）", () => {
    expect(rowCount(renderToString(<SkeletonBlock rows={5} />))).toBe(5);
    expect(rowCount(renderToString(<SkeletonBlock rows={1} />))).toBe(1);
  });

  it("壳串 = 描边卡 + 16px 内边距 + 行距 12px，圆角 8px（与 `card` 同值）", () => {
    const html = renderToString(<SkeletonBlock />);
    expect(html).toContain("space-y-3 rounded-lg border border-border p-4");
    for (const cls of ["space-y-3", "rounded-lg", "border-border", "p-4"]) {
      expect(html).toContain(cls);
    }
    expect(html).not.toContain("rounded-md");
  });

  it("行样式单源 = `skeletonClass`（不复制 animate-pulse / rounded / bg-muted 的实现细节）", () => {
    const html = renderToString(<SkeletonBlock rows={2} />);
    expect(html).toContain("animate-pulse");
    expect(html).toContain("h-9");
  });

  it("调用点附加类与壳串合并（网格 / 外边距由调用点给）", () => {
    const html = renderToString(<SkeletonBlock className="mt-2 md:col-span-2" />);
    expect(html).toContain("mt-2");
    expect(html).toContain("md:col-span-2");
  });
});

function renderSaveStatus(state: SaveState, savedAt: Date | null = null): string {
  return renderToString(<SaveStatus state={state} savedAt={savedAt} />).replace(
    /<!--[^>]*-->/g,
    "",
  );
}

describe("SaveStatus（保存态四态）", () => {
  it("idle → 不渲染（页面无保存动作时不留空占位）", () => {
    expect(renderSaveStatus("idle")).toBe("");
  });

  it("pending → 「编辑中…」（输入即 pending，不谎报已保存）", () => {
    const html = renderSaveStatus("pending");
    expect(html).toContain("编辑中…");
    expect(html).not.toContain("已保存");
  });

  it("saving → 「保存中…」", () => {
    expect(renderSaveStatus("saving")).toContain("保存中…");
  });

  it("saved + 时刻 → 「已保存 · HH:MM」（本地时刻，`formatSavedAt` 同源）", () => {
    const html = renderSaveStatus("saved", new Date(2026, 9, 1, 9, 5));
    expect(html).toContain("已保存 · 09:05");
  });

  it("saved 但无时刻 → 不渲染（不画「已保存 ·」半个文案）", () => {
    expect(renderSaveStatus("saved", null)).toBe("");
  });

  it("字号 / 字色沿用 `text-xs text-muted-foreground`（不新增视觉语言）", () => {
    for (const html of [renderSaveStatus("pending"), renderSaveStatus("saving"), renderSaveStatus("saved", new Date())]) {
      expect(html).toContain("text-xs");
      expect(html).toContain("text-muted-foreground");
    }
  });
});

function renderDiff(props: Partial<TextDiffProps> & Pick<TextDiffProps, "oldText" | "newText">): string {
  return renderToString(createElement(TextDiff, { ariaLabel: "与当前正文的差异", ...props })).replace(
    /<!-- -->/g,
    "",
  );
}

describe("TextDiff（通用 unified diff）", () => {
  it("两段相同 → 一致文案；行级计数为 0", () => {
    const html = renderDiff({ oldText: "甲", newText: "甲", identicalText: "与当前正文完全一致" });
    expect(html).toContain("与当前正文完全一致");
    expect(html).toContain("+0 · -0");
  });

  it("增删行带 + / - 前缀与可访问分组名", () => {
    const html = renderDiff({ oldText: "甲\n乙", newText: "甲\n丙" });
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="与当前正文的差异"');
    expect(html).toContain(">+<");
    expect(html).toContain(">-<");
  });

  it("超过 maxChars → 只显示上限提示，不渲染 diff 行", () => {
    const html = renderDiff({ oldText: "abc", newText: "abc", maxChars: 2 });
    expect(html).toContain("内容过大");
    expect(html).toContain("旧版 3 字 / 当前 3 字");
    expect(html).not.toContain('role="group"');
  });

  it("超过 maxRows → 只显示行数上限提示，不渲染 diff 行", () => {
    const html = renderDiff({ oldText: "1\n2\n3\n4", newText: "一\n二\n三\n四", maxRows: 2 });
    expect(html).toContain("差异行过多");
    expect(html).toContain("上限 2 行");
    expect(html).not.toContain('role="group"');
  });

  it("copyOld 回调存在时才渲染复制按钮，文案可覆盖", () => {
    const without = renderDiff({ oldText: "甲", newText: "乙" });
    expect(without).not.toContain("复制旧版本");
    const withCopy = renderDiff({
      oldText: "甲",
      newText: "乙",
      copyOld: () => {},
      copyOldLabel: "复制内置原文",
    });
    expect(withCopy).toContain("复制内置原文");
  });
});

describe("TagChip（用户标签：tint 底）", () => {
  it("按文案 hash 取 tint 类 + 墨字 + 与 TypeChip 同形状类", () => {
    const html = renderToString(<TagChip>宗门</TagChip>);
    expect(html).toContain("bg-tag-yellow");
    expect(html).toContain("text-foreground");
    expect(html).toContain("rounded-sm");
    expect(html).toContain("text-xs");
  });

  it("富内容（非单字符串 children）显式给 label 时按 label 取色；不给则回落首色且不抛错", () => {
    expect(renderToString(<TagChip label="宗门">宗门 →</TagChip>)).toContain("bg-tag-yellow");
    expect(renderToString(<TagChip>{["宗门", "→"]}</TagChip>)).toContain("bg-tag-sky");
  });
});

describe("TypeChip（类型/分类徽标：中性底，不参与 tint）", () => {
  it("描边式：浅底 + 1px 彩色边框 + 随主题翻转的字色，且**不含**任何 tint 底色类", () => {
    const html = renderToString(<TypeChip>章</TypeChip>);
    expect(html).toContain("bg-accent");
    expect(html).toContain("border-type-badge-border");
    expect(html).toContain("text-foreground");
    expect(html).not.toContain("bg-tag-");
    expect(html).not.toContain("bg-type-badge");
    expect(html).not.toContain("border-type-badge-border-soft");
  });

  it('tone="soft"：只换边框类（软灰）——默认红褐类不得并存', () => {
    const html = renderToString(<TypeChip tone="soft">章</TypeChip>);
    expect(html).toContain("border-type-badge-border-soft");
    expect(html).not.toMatch(/border-type-badge-border(?!-)/);
    expect(html).toContain("bg-accent");
    expect(html).toContain("text-foreground");
    expect(html).not.toContain("bg-tag-");
  });

  it("形状类与 TagChip 一致（并排时基线/圆角/字号不漂移）", () => {
    const html = renderToString(<TypeChip>章</TypeChip>);
    for (const cls of ["inline-flex", "items-center", "rounded-sm", "px-1", "py-0.5", "text-xs", "whitespace-nowrap"]) {
      expect(html, cls).toContain(cls);
    }
  });

  it("附加类与 children 照传（截断/伸缩由调用点给）", () => {
    const html = renderToString(<TypeChip className="shrink-0 truncate">大纲节点</TypeChip>);
    expect(html).toContain("shrink-0");
    expect(html).toContain("truncate");
    expect(html).toContain("大纲节点");
  });
});

function renderToggle({
  side = "left",
  collapsed = false,
  label = "大纲树",
}: {
  side?: "left" | "right";
  collapsed?: boolean;
  label?: string;
} = {}): string {
  return renderToString(
    <PanelToggleButton side={side} collapsed={collapsed} label={label} onToggle={() => {}} />,
  );
}

describe("PanelToggleButton · 面板图形", () => {
  it("`side=\"left\"` 竖线靠左、`side=\"right\"` 靠右（同一枚 24 viewBox 圆角矩形）", () => {
    const left = renderToggle({ side: "left" });
    expect(left).toContain('d="M9 4 V20"');
    expect(left).not.toContain('d="M15 4 V20"');
    expect(left).toContain('viewBox="0 0 24 24"');
    expect(left).toContain("<rect ");

    const right = renderToggle({ side: "right" });
    expect(right).toContain('d="M15 4 V20"');
    expect(right).not.toContain('d="M9 4 V20"');
    expect(right).toContain('viewBox="0 0 24 24"');
  });

  it("普通 icon-button 表皮：不是圆钮，也不用图标字体（`anticon` / 双箭头都不在）", () => {
    const html = renderToggle();
    expect(html).toContain("ant-btn");
    expect(html).not.toContain("ant-btn-circle");
    expect(html).not.toContain("anticon");
    expect(html).not.toContain("ant-btn-primary");
  });
});

describe("PanelToggleButton · 状态只走 aria / title", () => {
  it("展开态：`收起<label>` + `aria-expanded=\"true\"`", () => {
    const html = renderToggle({ label: "卷章导航栏" });
    expect(html).toContain('aria-label="收起卷章导航栏"');
    expect(html).toContain('title="收起卷章导航栏"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).not.toContain("展开卷章导航栏");
  });

  it("收起态：`展开<label>` + `aria-expanded=\"false\"`，图标仍是同一枚（不换向）", () => {
    const html = renderToggle({ side: "right", collapsed: true, label: "右侧详情" });
    expect(html).toContain('aria-label="展开右侧详情"');
    expect(html).toContain('title="展开右侧详情"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("收起右侧详情");
    expect(html).toContain('d="M15 4 V20"');
  });
});

function lineCount(html: string): number {
  return (html.match(/select-none/g) ?? []).length;
}

describe("TextBlock · 行号与换行", () => {
  it("按逻辑行编号：`\\n` 决定行数，空行也占一行", () => {
    const html = renderToString(<TextBlock text={"第一行\n\n第三行"} label="示例" />);
    expect(lineCount(html)).toBe(3);
    expect(html).toContain("第一行");
    expect(html).toContain("第三行");
  });

  it("软折的续行不重复编号：单条长文本只有一个行号", () => {
    const long = "很长的单行文本".repeat(50);
    expect(lineCount(renderToString(<TextBlock text={long} label="长行" />))).toBe(1);
  });

  it("缺省软折（`whitespace-pre-wrap`）；关掉 = 逐行不折（`whitespace-pre`）", () => {
    expect(renderToString(<TextBlock text="a" label="a" />)).toContain("whitespace-pre-wrap");
    const nowrap = renderToString(<TextBlock text="a" label="a" defaultWrap={false} />);
    expect(nowrap).toContain("whitespace-pre");
    expect(nowrap).not.toContain("whitespace-pre-wrap");
  });

  it("行号不进读屏也不进选区（`aria-hidden` + `select-none`），正文原样输出", () => {
    const html = renderToString(<TextBlock text="原样 <b>不解析</b>" label="原文" />);
    expect(html).toContain("原样 &lt;b&gt;不解析&lt;/b&gt;");
    expect(html).toContain('aria-hidden="true"');
  });
});

describe("TextBlock · 壳与复制入口", () => {
  it("壳 = 描边 + 淡底 + 6px 圆角（与它替换掉的裸 `pre` 同档，迁移零像素漂移）", () => {
    const html = renderToString(<TextBlock text="a" label="a" />);
    for (const cls of ["rounded-md", "border-border", "bg-muted/40", "font-mono", "text-xs", "max-h-96"]) {
      expect(html).toContain(cls);
    }
  });

  it("调用点给 `className` 时与壳串合并（外边距 / 网格位置由调用点决定）", () => {
    const html = renderToString(<TextBlock text="a" label="a" className="mt-2" />);
    expect(html).toContain("mt-2");
    expect(html).toContain("rounded-md");
  });

  it("不传 `onCopy` 就没有复制按钮（避免与块外的复制入口重复）", () => {
    expect(renderToString(<TextBlock text="a" label="a" />)).not.toMatch(/复\s*制/);
  });

  it("传了 `onCopy` 才渲染复制按钮", () => {
    expect(renderToString(<TextBlock text={"a\nb"} label="a" onCopy={() => {}} />)).toMatch(/复\s*制/);
  });

  it("`label` 进 `aria-label`（读屏与测试定位同一个名）", () => {
    expect(renderToString(<TextBlock text="a" label="工具声明" />)).toContain('aria-label="工具声明"');
  });
});

describe("ErrorBanner", () => {
  it("row：有 onRetry 时渲染重试按钮，且排在消息之后", () => {
    const html = renderToString(<ErrorBanner message="保存失败" onRetry={() => {}} />);
    expect(html).toContain("保存失败");
    expect(html).toMatch(/重\s?试/);
    expect(html.indexOf("保存失败")).toBeLessThan(html.search(/<button/));
  });

  it("row：无 onRetry 时不渲染按钮", () => {
    const html = renderToString(<ErrorBanner message="只读错误" />);
    expect(html).toContain("只读错误");
    expect(html).not.toContain("<button");
  });

  it("actions 插槽按调用点给的节点渲染", () => {
    const html = renderToString(
      <ErrorBanner message="章节不存在" actions={<a href="#/writing">返回章节目录</a>} />,
    );
    expect(html).toContain("返回章节目录");
    expect(html).toContain('href="#/writing"');
  });

  it("stack：按钮走 block（竖排整宽）", () => {
    const html = renderToString(
      <ErrorBanner layout="stack" message="加载失败" onRetry={() => {}} />,
    );
    expect(html).toContain("加载失败");
    expect(html).toContain("ant-btn-block");
  });

  it("壳类串只有一个来源；className 只追加外边距", () => {
    const html = renderToString(<ErrorBanner className="mb-3" message="x" />);
    expect(html).toContain("mb-3");
    expect(html.match(/border-destructive\/30/g)).toHaveLength(1);
  });

  it("row 的几何：消息可伸缩 + gap-3（不允许各调用点再拼 gap-2）", () => {
    const html = renderToString(<ErrorBanner message="x" onRetry={() => {}} />);
    expect(html).toContain("gap-3");
    expect(html).not.toContain("gap-2");
    expect(html).toContain("min-w-0 flex-1");
  });

  it("组件内不含外边距（外边距由调用点给）", () => {
    const html = renderToString(<ErrorBanner message="x" />);
    expect(html).not.toMatch(/\b(?:m|mb|mt|ml|mr|mx|my)-[0-9.]/);
  });

  it("stack 的几何：竖排 + gap-2，消息不伸缩", () => {
    const html = renderToString(
      <ErrorBanner layout="stack" message="x" onRetry={() => {}} />,
    );
    expect(html).toContain("flex-col");
    expect(html).toContain("gap-2");
    expect(html).not.toContain("min-w-0 flex-1");
  });
});

function renderHeader(ui: React.ReactElement): string {
  return renderToString(ui).replace(/<!--[^>]*-->/g, "");
}

describe("PanelHeader · 几何（标题行 40 + 元信息行 24 + 分割线）", () => {
  it("标题行固定 40px，标题 = 16px / 600 单行截断（不换行、不是 PageTitle 的 20px）", () => {
    const html = renderHeader(<PanelHeader title="卷章" />);
    expect(html).toContain("flex h-10 min-w-0 items-center gap-2");
    expect(html).toContain("truncate text-base font-semibold");
    expect(html).toContain(">卷章<");
    expect(html).not.toContain("flex-wrap");
    expect(html).not.toContain("ant-typography");
  });

  it("元信息行恒渲染 24px（不传 meta 也留白）；带内容时原样放入同一行", () => {
    const empty = renderHeader(<PanelHeader title="卷章" />);
    expect(empty).toContain('<div class="flex h-6 min-w-0 items-center gap-2"></div>');

    const withMeta = renderHeader(<PanelHeader title="写作" meta={<span>1.2 千字</span>} />);
    expect(withMeta).toContain("flex h-6 min-w-0 items-center gap-2");
    expect(withMeta).toContain("<span>1.2 千字</span>");
  });

  it("分割线紧跟元信息行 = T+64；组件自带 mb-4 / shrink-0", () => {
    const html = renderHeader(<PanelHeader title="写作" />);
    expect(html).toContain("mb-4 flex shrink-0 flex-col");
    expect(html).toContain("h-px w-full shrink-0 bg-border");
    expect(html.indexOf("h-10")).toBeLessThan(html.indexOf("h-6"));
    expect(html.indexOf("h-6")).toBeLessThan(html.indexOf("h-px"));
  });

  it("横向内距只加在两行包装上：分割线是 header 的直接子节点（全幅横贯列宽）", () => {
    const html = renderHeader(<PanelHeader title="卷章" />);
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
    const html = renderHeader(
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
    const detail = renderHeader(
      <PanelHeader title="正文" className="mb-4 -mx-6" insetClassName="px-6" />,
    );
    expect(detail).toContain("flex shrink-0 flex-col mb-4 -mx-6");
    expect(detail).toContain('<div class="flex flex-col px-6">');

    const rail = renderHeader(<PanelHeader title="卷章" className="mb-0" />);
    expect(rail).toContain('<header class="flex shrink-0 flex-col mb-0">');
    expect(rail).toContain('<div class="flex flex-col px-3">');
    expect(rail).not.toContain("mb-4");
  });
});

describe("SectionCard（内部 antd Card）", () => {
  it("antd Card + Typography.Title level={5}，无手写衬线标题", () => {
    const html = renderToString(
      <SectionCard title="项目信息" action={<button type="button">编辑</button>}>
        内容
      </SectionCard>,
    );
    expect(html).toContain("ant-card");
    expect(html).toContain("ant-typography");
    expect(html).toContain("<h5");
    expect(html).not.toContain("font-serif");
    expect(html).toContain("编辑");
    expect(html).toContain("内容");
  });

  it("缺省标题不渲染标题行", () => {
    const html = renderToString(<SectionCard>无标题区块</SectionCard>);
    expect(html).not.toContain("<h5");
    expect(html).toContain("无标题区块");
  });
});

describe("EmptyState（内部 antd Empty）", () => {
  it("虚线卡 + 灰字说明，且不渲染 antd 插图", () => {
    const html = renderToString(<EmptyState>还没有书，先创建一本</EmptyState>);
    expect(html).toContain("还没有书，先创建一本");
    expect(html).toContain("rounded-lg border border-dashed");
    expect(html).toContain("ant-empty-image");
    expect(html).toMatch(/ant-empty-image[^"]*hidden/);
    expect(html).not.toContain("<svg");
  });

  it("padding 档位与 action 透传", () => {
    const html = renderToString(
      <EmptyState padding="sm" action={<button type="button">新建</button>}>
        空
      </EmptyState>,
    );
    expect(html).toContain("py-10");
    expect(html).toContain("新建");
  });
});

describe("uniqueStrings（datalist 候选聚合）", () => {
  it("去重 + 保序 + 过滤空串/非字符串", () => {
    expect(uniqueStrings(["势力", "势力", "宗门", "", undefined])).toEqual(["势力", "宗门"]);
  });

  it("空输入 → 空数组", () => {
    expect(uniqueStrings([])).toEqual([]);
    expect(uniqueStrings(["", undefined])).toEqual([]);
  });
});
