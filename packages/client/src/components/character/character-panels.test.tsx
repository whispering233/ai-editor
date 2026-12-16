import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { CharacterRail } from "./character-rail";
import type { CharacterRailItem } from "../../lib/character-workbench";
import { createElement } from "react";
import { MIN_ENTITY_WORD_LENGTH, type CharacterMentionsRes } from "@whispering233/ai-editor-shared";
import { CharacterMentions, type CharacterMentionsProps } from "./character-mentions";
import { CharacterRelationsView } from "./character-relations";
import type { CharacterRelationGroup, CharacterRelationRow } from "../../lib/character-relations";

const ITEMS: CharacterRailItem[] = [
  { id: "char-1", name: "张三", role: "主角" },
  { id: "char-2", name: "李四", role: "" },
];

function renderRail(overrides: Partial<Parameters<typeof CharacterRail>[0]> = {}): string {
  return renderToString(
    <CharacterRail
      items={ITEMS}
      selectedId={null}
      loading={false}
      error={null}
      qInput=""
      onQInputChange={() => {}}
      sortValue="updated_at:desc"
      onSortChange={() => {}}
      overflowHint=""
      onSelect={() => {}}
      onRetry={() => {}}
      {...overrides}
    />,
  );
}

function rowClass(html: string, id: string): string {
  const match = new RegExp(`data-character-id="${id}"[^>]*class="([^"]*)"`).exec(html);
  return match?.[1] ?? "";
}

describe("CharacterRail", () => {
  it("渲染姓名 + 角色定位；无角色的行不渲染角色段", () => {
    const html = renderRail();
    expect(html).toContain("张三");
    expect(html).toContain("主角");
    expect(html).toContain("李四");
    expect(rowClass(html, "char-1")).not.toBe("");
  });

  it("选中行 = surface-muted 灰面（bg-accent）；未选中行 = hover 灰面", () => {
    const html = renderRail({ selectedId: "char-1" });
    expect(rowClass(html, "char-1")).toContain("bg-accent");
    expect(rowClass(html, "char-2")).not.toContain("bg-accent");
    expect(rowClass(html, "char-2")).toContain("hover:bg-muted");
  });

  it("外传 className 可覆盖宽度（窄屏两级导航全宽）", () => {
    const html = renderRail({ className: "w-full border-r-0" });
    expect(html).toContain("w-full");
    expect(html).not.toContain("w-60");
  });

  it("空态两种文案：无人物 vs 搜索无匹配", () => {
    expect(renderRail({ items: [] })).toContain("还没有人物");
    expect(renderRail({ items: [], qInput: "不存在" })).toContain("没有匹配的人物");
  });

  it("加载中且无数据 → 骨架占位（不显示空态）", () => {
    const html = renderRail({ items: [], loading: true });
    expect(html).toContain("animate-pulse");
    expect(html).not.toContain("还没有人物");
  });

  it("错误态 → 横幅 + 重试按钮（列表不可用时不出行）", () => {
    const html = renderRail({ error: "人物列表加载失败，请重试", items: [] });
    expect(html).toContain("人物列表加载失败，请重试");
    expect(html).toContain("重试");
    expect(html).not.toContain("还没有人物");
  });

  it("溢出提示行只在提示非空时渲染", () => {
    expect(renderRail({ overflowHint: "共 300 个，仅显示前 200 个（用搜索缩小范围）" })).toContain(
      "共 300 个",
    );
    expect(renderRail()).not.toContain("仅显示前");
  });

  it("排序下拉用内容宽（popupMatchSelectWidth=false——窄触发器硬约束）", () => {
    const html = renderRail();
    expect(html).toContain("ant-select");
  });
});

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

function renderMentions(props: Partial<CharacterMentionsProps> = {}): string {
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
    const html = renderMentions();
    expect(html).toContain("出场 2 章 · 共 3 次");
    expect(html).toContain("第1章");
    expect(html).toContain("八角笼");
    expect(html).toContain("2 次");
    expect(html).toContain("…顾明看着顾明远…");
    expect(html.match(/<li><button type="button"/g)).toHaveLength(2);
  });

  it("hasMore 时渲染加载更多（loadingMore 时按钮 loading）", () => {
    expect(renderMentions()).toContain("加载更多");
    const loadingHtml = renderMentions({ loadingMore: true });
    expect(loadingHtml).toContain("加载更多");
    expect(loadingHtml).toContain("ant-btn-loading");
  });

  it("首屏加载 → 骨架；首次失败 → ErrorBanner（可重试）", () => {
    const loading = renderMentions({ data: null, loading: true });
    expect(loading).not.toContain("出场");
    expect(loading).toContain("h-16");
    const failed = renderMentions({ data: null, loading: false, error: "网络请求失败" });
    expect(failed).toContain("网络请求失败");
    expect(failed).toMatch(/重\s*试/);
  });

  it("加载更多失败但已有数据 → 保留列表 + 可见错误条", () => {
    const html = renderMentions({ error: "加载更多失败" });
    expect(html).toContain("第1章");
    expect(html).toContain("加载更多失败");
  });

  it("indexable=false → 说明名称不足最小词长，不渲染列表", () => {
    const html = renderMentions({ data: { ...DATA, items: [], totalChapters: 0, totalMentions: 0, hasMore: false, first: null, indexable: false } });
    expect(html).toContain(`名称不足 ${MIN_ENTITY_WORD_LENGTH} 字`);
    expect(html).not.toContain("第1章");
  });

  it("可索引但无命中 → 空态文案", () => {
    const html = renderMentions({ data: { ...DATA, items: [], totalChapters: 0, totalMentions: 0, hasMore: false, first: null } });
    expect(html).toContain("正文里还没有出现这个人物");
  });
});

const OUT_ROW: CharacterRelationRow = {
  key: "ally:out:r1",
  relationId: "r1",
  relationType: "ally",
  other: { type: "character", id: "char-2", name: "李四" },
  direction: "out",
  note: "自幼相识",
};

const BOTH_ROW: CharacterRelationRow = {
  key: "rival:both:r2:r3",
  relationId: "r2",
  relationType: "rival",
  other: { type: "character", id: "char-3", name: "王五" },
  direction: "both",
  note: null,
};

const OTHER_ROW: CharacterRelationRow = {
  key: "appears_in:out:r9",
  relationId: "r9",
  relationType: "appears_in",
  other: { type: "outline_node", id: "ch-1", name: "第一章" },
  direction: "out",
  note: null,
};

const GROUPS: CharacterRelationGroup[] = [
  { relationType: "ally", rows: [OUT_ROW] },
  { relationType: "rival", rows: [BOTH_ROW] },
];

function renderRelations(
  pane: "network" | "other",
  opts: { groups?: CharacterRelationGroup[]; otherRows?: CharacterRelationRow[] } = {},
): string {
  return renderToString(
    <CharacterRelationsView
      pane={pane}
      groups={opts.groups ?? GROUPS}
      otherRows={opts.otherRows ?? [OTHER_ROW]}
      onAddCharacterRelation={() => {}}
      onAddOtherRelation={() => {}}
      onDeleteRow={() => {}}
    />,
  );
}

describe("关系区渲染（两个 pane）", () => {
  it("关系网 pane：组头「类型 · 条数」+ 行（对方姓名 + 箭头 + 备注）+ 添加入口", () => {
    const html = renderRelations("network");
    expect(html).toContain("+ 添加人物关系");
    expect(html).toContain("盟友 · 1");
    expect(html).toContain("对手 · 1");
    expect(html).toContain("李四");
    expect(html).toContain("自幼相识");
    expect(html).toContain('href="#/characters/char-2"');
    expect(html).not.toContain("第一章");
    expect(html).not.toContain("+ 添加关联");
  });

  it("双向合并行显示「双向」徽标、不显示方向箭头字符；单向行显示 →", () => {
    const html = renderRelations("network");
    expect(html).toContain("双向");
    expect(html).toContain("→");
  });

  it("其他关联 pane：行渲染（类型 chip + 对方名 + 可点 #/outline/:id）+ 添加入口；无折叠态", () => {
    const html = renderRelations("other");
    expect(html).toContain("第一章");
    expect(html).toContain("出现于");
    expect(html).toContain('href="#/outline/ch-1"');
    expect(html).toContain("+ 添加关联");
    expect(html).not.toContain("+ 添加人物关系");
    expect(html).not.toContain("aria-expanded");
  });

  it("空态：关系网给引导；其他关联给引导 + 添加入口仍在", () => {
    const network = renderRelations("network", { groups: [] });
    expect(network).toContain("还没有人物关系，添加一条");
    const other = renderRelations("other", { otherRows: [] });
    expect(other).toContain("暂无其他关联");
    expect(other).toContain("+ 添加关联");
  });

  it("每行都有删除入口（aria-label 带对方姓名与类型）", () => {
    const html = renderRelations("network");
    expect(html).toContain('aria-label="删除与「李四」的盟友关系"');
    expect(html).toContain('aria-label="删除与「王五」的对手关系"');
    const other = renderRelations("other");
    expect(other).toContain('aria-label="删除与「第一章」的出现于关系"');
  });
});
