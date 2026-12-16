import { renderToString } from "react-dom/server";
import { describe, expect, it, afterEach } from "vitest";
import ReferenceList from "./ReferenceList";
import TextAnalysis from "./TextAnalysis";
import WritingStats from "./WritingStats";
import Settings from "./Settings";
import type { EntitySummary, PracticePieceSummary } from "@whispering233/ai-editor-shared";
import HookPanel, { HookGroupSection } from "./HookPanel";
import { writtenUnresolvedByHookId } from "../lib/hook-panel";
import type { WrittenUnresolvedHookItem } from "../lib/api";
import { minutesAgo, renderHtml } from "../test-fixtures";
import Free, { FreeList, FreePieceRow } from "./Free";

const html = renderToString(<ReferenceList />);

describe("参考资料列表页页头", () => {
  it("不再有文件扫描入口（「扫描」按钮 / 「未同步的本地文档」提示条）", () => {
    expect(html).not.toContain("扫描");
    expect(html).not.toContain("未同步");
  });

  it("新建入口 = 「导入 md 新建」+「新建」（旧的 md / link 双分流已删）", () => {
    expect(html).toContain("导入 md 新建");
    expect(html).toContain("新建");
    expect(html).not.toContain("新建 md 文档");
    expect(html).not.toContain("新建外源链接");
  });

  it("导入入口的隐藏文件框只收 markdown（md 新建；块 JSON 的导入在详情页）", () => {
    expect(html).toContain('accept=".md,.markdown,text/markdown"');
  });
});

function renderTextAnalysis(): string {
  return renderToString(<TextAnalysis />).replace(/<!--[^>]*-->/g, "");
}

describe("小说分析页骨架", () => {
  it("页头常驻模板 + 标题「小说分析」+ 口径说明（未加载时只有「纯本地统计」）", () => {
    const html = renderTextAnalysis();
    expect(html).toContain("flex h-full min-h-0 flex-col");
    expect(html).toContain("flex min-h-0 flex-1 flex-col overflow-y-auto");
    expect(html).toContain("小说分析");
    expect(html).toContain("纯本地统计");
  });

  it("加载态 = Skeleton，不渲染空表", () => {
    const html = renderTextAnalysis();
    expect(html).toContain("ant-skeleton");
    expect(html).not.toContain("<table");
  });

  it("四个 tab 恒渲染（配置末位）：空书 / 加载中也能进配置", () => {
    const html = renderTextAnalysis();
    const labels = ["词云", "词频", "关键词", "配置"].map((label) => html.indexOf(label));
    for (const index of labels) expect(index).toBeGreaterThanOrEqual(0);
    expect(labels).toEqual([...labels].sort((a, b) => a - b));
  });
});

function renderWritingStats(): string {
  return renderToString(<WritingStats />).replace(/<!--[^>]*-->/g, "");
}

describe("码字统计页骨架", () => {
  it("页头常驻模板 + 标题「码字统计」+ 口径说明", () => {
    const html = renderWritingStats();
    expect(html).toContain("flex h-full min-h-0 flex-col");
    expect(html).toContain("flex min-h-0 flex-1 flex-col overflow-y-auto");
    expect(html).toContain("码字统计");
    expect(html).toContain("按天累计新增正文字数 · 删除不扣减");
  });

  it("加载态也渲染「悬浮面板」开关卡（唯一重开入口不被数据失败锁死）", () => {
    const html = renderWritingStats();
    expect(html).toContain("悬浮面板");
    expect(html).toContain('aria-label="码字统计悬浮面板"');
    expect(html).toContain("关闭后写作页右下角的统计入口与面板一起隐藏");
  });

  it("加载态 = 摘要 + 两块卡骨架（Skeleton），不渲染空图表", () => {
    const html = renderWritingStats();
    expect(html).toContain("ant-skeleton");
    expect(html).toContain("码字日历");
    expect(html).toContain("码字趋势");
    expect(html).not.toContain("码字热力");
  });
});

describe("settings-tabs（隔离作用域）", () => {
function setWindow(value: unknown): void {
  (globalThis as unknown as { window?: unknown }).window = value;
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const BRIDGE = {
  pickDirectory: async () => null,
  getLibraryRoot: async () => "/books",
  changeLibraryRoot: async () => null,
};

describe("设置页二级 tab", () => {
  it("浏览器形态（无桥）：无「通用」，顺序 = AI 模型 → 高级 → 项目规则 → 备份 → 快捷键", () => {
    const html = renderToString(<Settings />);
    expect(html).not.toContain("通用");
    expect(html.indexOf("高级")).toBeGreaterThan(html.indexOf("AI 模型"));
    expect(html.indexOf("高级")).toBeLessThan(html.indexOf("项目规则"));
    const order = ["AI 模型", "高级", "项目规则", "备份", "快捷键"].map((label) => html.indexOf(label));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("桌面版（有桥）：「通用」排在首位，「快捷键」仍在末位", () => {
    setWindow({ aiEditorDesktop: BRIDGE });
    const html = renderToString(<Settings />);
    expect(html).toContain("通用");
    expect(html.indexOf("通用")).toBeLessThan(html.indexOf("AI 模型"));
    expect(html.indexOf("快捷键")).toBeGreaterThan(html.indexOf("备份"));
  });
});
});

const hook = (id: string, name: string, status: string): EntitySummary => ({
  id,
  type: "hook",
  name,
  summary: { status },
  createdAt: "2026-08-01T10:00:00Z",
  updatedAt: "2026-08-01T10:00:00Z",
});

const WRITTEN: WrittenUnresolvedHookItem[] = [
  {
    id: "hook-1",
    name: "断剑来历",
    status: "planted",
    expectedResolveNodeId: "ch-2",
    expectedResolveChapterNumber: 2,
    expectedResolveChapterTitle: "旧盟友",
  },
];

function section(hooks: EntitySummary[], written: WrittenUnresolvedHookItem[]): string {
  return renderToString(
    <HookGroupSection
      title="活跃"
      icon={<span />}
      hooks={hooks}
      writtenUnresolvedById={writtenUnresolvedByHookId(written)}
      depEdges={[]}
      depEdgesFailed
      chains={{}}
      onToggleChain={() => {}}
      onDetail={() => {}}
      onLifecycle={() => {}}
      onEdit={() => {}}
      onDelete={() => {}}
      onRelationCreated={() => {}}
    />,
  );
}

describe("伏笔页 · 「已写未回收」行标记", () => {
  const items = [
    hook("hook-1", "断剑来历", "planted"),
    hook("hook-2", "旧盟友背叛", "progressing"),
  ];

  it("命中行带标记，`title` 给预计回收章（章号 + 章名）", () => {
    const html = section(items, WRITTEN);
    expect(html.match(/已写未回收/g)).toHaveLength(1);
    expect(html).toContain("预计回收：第2章 旧盟友");
  });

  it("无命中：两行都不带标记（整页不会多出一条噪声）", () => {
    expect(section(items, [])).not.toContain("已写未回收");
  });
});

describe("伏笔页 · 「只看已写未回收」筛选", () => {
  it("页头常驻筛选控件，初始未激活（组件态：刷新即清，不持久化）", () => {
    const html = renderToString(<HookPanel />);
    expect(html).toContain("只看");
    expect(html).toContain("已写未回收</button>");
    expect(html).toContain('aria-pressed="false"');
  });
});

function makePiece(overrides: Partial<PracticePieceSummary> = {}): PracticePieceSummary {
  return {
    id: "pf-1",
    topic: "写一段雨夜的告别",
    brief: "",
    topicSource: "user",
    charCount: 0,
    hasDraft: false,
    hasFeedback: false,
    createdAt: minutesAgo(10),
    updatedAt: minutesAgo(5),
    ...overrides,
  };
}

describe("自由练习列表页容器（#/free）", () => {
  it("页头常驻模板：section 全高 + 内容进内层可滚容器", () => {
    const html = renderHtml(<Free />);
    expect(html).toContain("flex h-full min-h-0 flex-col");
    expect(html).toContain("flex min-h-0 flex-1 flex-col overflow-y-auto");
  });

  it("页头右端组 = [+ 新建题目] [让 AI 出题]", () => {
    const html = renderHtml(<Free />);
    expect(html).toContain("自由练习");
    expect(html).toContain("新建题目");
    expect(html).toContain("让 AI 出题");
  });

  it("首帧 = 骨架而非空态（空态只在真拿到空列表后出现，避免加载中误报「还没有」）", () => {
    const html = renderHtml(<Free />);
    expect(html).not.toContain("还没有练习篇");
  });
});

describe("列表主体（加载 / 空态 / 平铺行）", () => {
  it("空态：一行引导文案（指向页头的两个入口）", () => {
    const html = renderHtml(<FreeList pieces={[]} />);
    expect(html).toContain("还没有练习篇——新建题目，或让 AI 出一题");
  });

  it("加载中（null）→ 骨架，不给空态文案", () => {
    const html = renderHtml(<FreeList pieces={null} />);
    expect(html).not.toContain("还没有练习篇");
  });

  it("平铺：每篇一行（不分组、无标题行）", () => {
    const html = renderHtml(<FreeList pieces={[makePiece(), makePiece({ id: "pf-2" })]} />);
    expect(html.match(/href="#\/free\//g)).toHaveLength(2);
  });
});

describe("题目行（data-row：题目 + 四态徽标 + 相对时间）", () => {
  it("四态映射：待出题 / 待写稿 / 待点评 / 已点评（同一行只挂一枚徽标）", () => {
    const cases = [
      [{ topic: "", hasDraft: false, hasFeedback: false }, "待出题"],
      [{ topic: "题目", hasDraft: false, hasFeedback: false }, "待写稿"],
      [{ topic: "题目", hasDraft: true, hasFeedback: false }, "待点评"],
      [{ topic: "题目", hasDraft: true, hasFeedback: true }, "已点评"],
    ] as const;
    for (const [flags, label] of cases) {
      const html = renderHtml(<FreePieceRow piece={makePiece(flags)} />);
      expect(html, label).toContain(label);
      expect(html.match(/border-type-badge-border/g)).toHaveLength(1);
    }
  });

  it("行 = 题目（truncate）+ type-badge 徽标 + 相对时间（shared formatRelativeTime）", () => {
    const html = renderHtml(<FreePieceRow piece={makePiece()} />);
    expect(html).toContain("写一段雨夜的告别");
    expect(html).toContain("truncate");
    expect(html).toContain("border-type-badge-border");
    expect(html).toContain("5 分钟前");
    expect(html).not.toContain("topic_source");
    expect(html).not.toContain("topicSource");
  });

  it("空题 → 「（待出题）」灰字、不给 tooltip；时间与徽标照常在位", () => {
    const html = renderHtml(<FreePieceRow piece={makePiece({ topic: "  " })} />);
    expect(html).toContain("（待出题）");
    expect(html).toContain("text-muted-foreground");
    expect(html).not.toContain("title=");
    expect(html).toContain("5 分钟前");
  });

  it("整行 = 进该篇详情的链接（`#/free/:pieceId`）", () => {
    const html = renderHtml(<FreePieceRow piece={makePiece({ id: "pf-7" })} />);
    expect(html).toContain('<a href="#/free/pf-7"');
    expect(html).toContain("hover:bg-muted");
  });
});
