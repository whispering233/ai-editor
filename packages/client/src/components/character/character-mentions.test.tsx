// 人物「正文提及」tab 的 SSR 走查（仓内无 jsdom；交互由源码断言 + 浏览器核对承担）
// 契约：docs/ui/DESIGN.md `character-workbench`「正文提及」/ docs/api/30-api-entity.md mentions。
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MIN_ENTITY_WORD_LENGTH, type CharacterMentionsRes } from "@whispering233/ai-editor-shared";
import { CharacterMentions, type CharacterMentionsProps } from "./character-mentions";

const DATA: CharacterMentionsRes = {
  items: [
    {
      chapterId: "ch-1",
      chapterLabel: "第1章",
      chapterTitle: "八角笼",
      chapterNumber: 1,
      count: 2,
      snippets: ["…顾明看着顾明远…"],
    },
    {
      chapterId: "ch-2",
      chapterLabel: "第2章",
      chapterTitle: "雨夜",
      chapterNumber: 2,
      count: 1,
      snippets: ["顾明离开了。"],
    },
  ],
  totalChapters: 2,
  totalMentions: 3,
  offset: 0,
  limit: 50,
  hasMore: true,
  first: { chapterId: "ch-1", chapterLabel: "第1章", chapterTitle: "八角笼", chapterNumber: 1 },
  indexable: true,
};

function render(props: Partial<CharacterMentionsProps> = {}): string {
  const base: CharacterMentionsProps = {
    data: DATA,
    loading: false,
    loadingMore: false,
    error: null,
    onRetry: () => {},
    onLoadMore: () => {},
    onOpenChapter: () => {},
  };
  return renderToString(createElement(CharacterMentions, { ...base, ...props })).replace(
    /<!-- -->/g,
    "",
  );
}

describe("CharacterMentions（正文提及 tab）", () => {
  it("有数据：章号 + 章名 + 次数 + 摘录 + 汇总；行是原生 button", () => {
    const html = render();
    expect(html).toContain("出场 2 章 · 共 3 次");
    expect(html).toContain("第1章");
    expect(html).toContain("八角笼");
    expect(html).toContain("2 次");
    expect(html).toContain("…顾明看着顾明远…");
    expect(html.match(/<li><button type="button"/g)).toHaveLength(2);
  });

  it("hasMore 时渲染加载更多（loadingMore 时按钮 loading）", () => {
    expect(render()).toContain("加载更多");
    const loadingHtml = render({ loadingMore: true });
    expect(loadingHtml).toContain("加载更多");
    expect(loadingHtml).toContain("ant-btn-loading");
  });

  it("首屏加载 → 骨架；首次失败 → ErrorBanner（可重试）", () => {
    const loading = render({ data: null, loading: true });
    expect(loading).not.toContain("出场");
    expect(loading).toContain("h-16");
    const failed = render({ data: null, loading: false, error: "网络请求失败" });
    expect(failed).toContain("网络请求失败");
    expect(failed).toMatch(/重\s*试/);
  });

  it("加载更多失败但已有数据 → 保留列表 + 可见错误条", () => {
    const html = render({ error: "加载更多失败" });
    expect(html).toContain("第1章");
    expect(html).toContain("加载更多失败");
  });

  it("indexable=false → 说明名称不足最小词长，不渲染列表", () => {
    const html = render({ data: { ...DATA, items: [], totalChapters: 0, totalMentions: 0, hasMore: false, first: null, indexable: false } });
    expect(html).toContain(`名称不足 ${MIN_ENTITY_WORD_LENGTH} 字`);
    expect(html).not.toContain("第1章");
  });

  it("可索引但无命中 → 空态文案", () => {
    const html = render({ data: { ...DATA, items: [], totalChapters: 0, totalMentions: 0, hasMore: false, first: null } });
    expect(html).toContain("正文里还没有出现这个人物");
  });
});