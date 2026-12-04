// 调试页「会话上下文」卡的 SSR 走查（仓内无 jsdom ⇒ 只渲染纯展示层 `ContextInspectorView`）。
// 契约 = docs/ui/DESIGN.md `context-inspector`：三个折叠组默认收起、组头写「占三层字符」、
// 三段占比条、行内全文、无项目/无会话/失败三态、系统提示「读不到」与「空」可分辨。
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ContextReport, ContextSessionsRes } from "@whispering233/ai-editor-shared";
import { layerShares } from "../../lib/context-report";
import { ContextInspectorView, type ContextInspectorViewProps, type RowTextState } from "./context-report-view";
import { emptyContextSessions } from "../../lib/context-report";

/** SSR 在相邻文本节点间插 `<!-- -->`，断言前归一掉 */
const clean = (html: string): string => html.replace(/<!-- -->/g, "");

const SESSIONS: ContextSessionsRes = {
  chat: [
    {
      id: "c1",
      lastMessage: "聊天问题",
      messageCount: 4,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    },
  ],
  deduction: [
    {
      id: "d1",
      lastMessage: "推演轮",
      messageCount: 2,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
    },
  ],
  completion: [],
};

function report(overrides: Partial<ContextReport> = {}): ContextReport {
  return {
    session: {
      id: "c1",
      type: "chat",
      name: "一次聊天",
      model: "openai/gpt-4o-mini",
      thinkingLevel: "off",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
      entries: 12,
    },
    totals: {
      chars: 21_000,
      images: 1,
      turns: 2,
      messages: 9,
      leading: { chars: 0, messages: 0 },
    },
    lastRequest: { tokens: 12_345, input: 1_000, cacheRead: 11_000, cacheWrite: 345, trailingMessages: 2 },
    compactions: [],
    system: {
      available: true,
      chars: 900,
      sections: [
        { name: "preamble", label: "内核提示词", chars: 600, preview: "你是创作顾问…" },
        { name: "project_context", label: "项目规则（AGENTS.md）", chars: 300, preview: "<project_instructions>…" },
      ],
    },
    tools: {
      chars: 18_000,
      families: [
        { family: "query", label: "查询", count: 1, chars: 9_000 },
        { family: "common", label: "通用（联网）", count: 1, chars: 9_000 },
      ],
      items: [
        {
          name: "get_chapter_text",
          family: "query",
          chars: 9_000,
          descriptionChars: 8_000,
          paramsChars: 1_000,
          preview: "读章节正文…",
        },
        {
          name: "web_search",
          family: "common",
          chars: 9_000,
          descriptionChars: 7_000,
          paramsChars: 2_000,
          preview: "联网检索…",
        },
      ],
    },
    turns: [
      {
        entryId: "e1",
        index: 1,
        chars: 1_500,
        messages: 4,
        images: 0,
        user: 100,
        assistant: 900,
        toolResult: 400,
        thinking: 100,
        other: 0,
        toolNames: ["get_chapter_text"],
        preview: "第一轮问题",
      },
      {
        entryId: "e2",
        index: 2,
        chars: 600,
        messages: 3,
        images: 1,
        user: 100,
        assistant: 500,
        toolResult: 0,
        thinking: 0,
        other: 0,
        toolNames: [],
        preview: "第二轮问题",
      },
    ],
    turnsOmitted: 0,
    ...overrides,
  };
}

function render(overrides: Partial<ContextInspectorViewProps> = {}): string {
  const props: ContextInspectorViewProps = {
    sessions: SESSIONS,
    sessionsError: null,
    noProject: false,
    selectedKey: "chat:c1",
    report: report(),
    reportLoading: false,
    reportError: null,
    openGroups: {},
    rows: {},
    onSelect: () => {},
    onRefresh: () => {},
    onToggleGroup: () => {},
    onToggleRow: () => {},
    onCopy: () => {},
    ...overrides,
  };
  return clean(renderToString(<ContextInspectorView {...props} />));
}

describe("ContextInspectorView", () => {
  it("三个折叠组默认收起：组头在，明细不在", () => {
    const html = render();
    expect(html).toContain("系统提示");
    expect(html).toContain("工具声明");
    expect(html).toContain("历史消息");
    expect(html).not.toContain("查看全文");
    expect(html).not.toContain("内核提示词");
  });

  it("组头写「占三层字符」并给三项占比（条 = 三段宽度）", () => {
    const html = render();
    const shares = layerShares(report());
    expect(html).toContain("占三层字符");
    expect(html.match(/占三层字符 \d+%/g)?.length).toBe(3);
    for (const share of shares) expect(html).toContain(`width:${share.percent}%`);
    // 摘要行：真实 token 与「其后又有 N 条消息」
    expect(html).toContain("最近一次请求 12,345 tokens");
    expect(html).toContain("其后又有 2 条消息");
  });

  it("展开工具组：家族汇总 + 工具行 + 查看全文按钮 + 占本层占比", () => {
    const html = render({ openGroups: { tools: true } });
    expect(html).toContain("查询 · 1 个 · 9,000 字");
    expect(html).toContain("get_chapter_text");
    expect(html).toContain("web_search");
    expect(html).toContain("查看全文");
    // 9,000 / 18,000 = 50%（分母是工具层，不是三层总和）
    expect(html.match(/占本层 50%/g)?.length).toBe(2);
  });

  it("系统段与轮次的占比各自按本层算", () => {
    const sections = render({ openGroups: { system: true } });
    expect(sections).toContain("占本层 67%"); // 600 / 900
    expect(sections).toContain("占本层 33%"); // 300 / 900
    const turns = render({ openGroups: { messages: true } });
    expect(turns).toContain("占本层 71%"); // 1,500 / 2,100
    expect(turns).toContain("占本层 29%"); // 600 / 2,100
  });

  it("系统提示「读不到」与「空」可分辨", () => {
    const unavailable = render({
      openGroups: { system: true },
      report: report({ system: { available: false, chars: 0, sections: [] } }),
    });
    expect(unavailable).toContain("本会话没有系统提示快照");
    expect(unavailable).not.toContain("0 段");
  });

  it("历史消息组：上下文前缀行 + 轮行 + 截断说明", () => {
    const html = render({
      openGroups: { messages: true },
      report: report({ turnsOmitted: 5, totals: { ...report().totals, leading: { chars: 700, messages: 1 } } }),
    });
    expect(html).toContain("上下文前缀（压缩摘要等）");
    expect(html).toContain("第 1 轮");
    expect(html).toContain("第一轮问题");
    expect(html).toContain("另有 5 轮更早的消息未列出");
  });

  it("行内全文：展开后给 TextBlock（行号 / 换行 / 复制），不再是裸 pre", () => {
    const rows: Record<string, RowTextState> = {
      "tool:get_chapter_text": { text: '{"type":"object"}', chars: 99_999, truncated: true },
    };
    const html = render({ openGroups: { tools: true }, rows });
    expect(html).not.toContain("<pre");
    expect(html).toContain('role="region"');
    expect(html).toContain("换行");
    expect(html).toContain("复制");
    expect(html).toContain("已截断（原文 99,999 字）");
    expect(html).toContain("收起");
  });

  it("截断过的全文**不美化**（可能正好切在合法 JSON 边界），原样展示", () => {
    const rows: Record<string, RowTextState> = {
      "tool:get_chapter_text": { text: '{"type":"object"}', chars: 99_999, truncated: true },
    };
    const html = render({ openGroups: { tools: true }, rows });
    expect(html).toContain("{&quot;type&quot;:&quot;object&quot;}");
  });

  it("未截断的工具全文：JSON 缩进后展示（美化只在展示层）", () => {
    const rows: Record<string, RowTextState> = {
      "tool:get_chapter_text": { text: '读章节正文\n\n{"type":"object"}', chars: 40, truncated: false },
    };
    const html = render({ openGroups: { tools: true }, rows });
    expect(html).toContain('&quot;type&quot;: &quot;object&quot;');
    expect(html).toContain("读章节正文");
  });

  it("无项目 → 空态（不是错误条）；空清单 → 还没有会话；失败 → 错误条", () => {
    expect(render({ noProject: true, sessions: emptyContextSessions(), report: null })).toContain("先打开一本书");
    expect(render({ sessions: emptyContextSessions(), report: null })).toContain("还没有会话");
    const failed = render({ sessions: null, report: null, sessionsError: "读取会话清单失败" });
    expect(failed).toContain("读取会话清单失败");
  });

  it("压缩提示行只在有压缩时渲染", () => {
    expect(render()).not.toContain("已压缩");
    const compacted = render({
      report: report({ compactions: [{ entryId: "k1", tokensBefore: 98_000, summaryChars: 400 }] }),
    });
    expect(compacted).toContain("已压缩 1 次 · 最近一次压缩前 98,000 tokens");
  });
});
