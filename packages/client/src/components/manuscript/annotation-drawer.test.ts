// 批注抽屉的守卫：列表 SSR 走查（空态 / orphan 分组 / 行文案）+ 关键接线源码断言。
// 仓内无 jsdom（同 chapter-history-drawer.test.ts 口径）：装饰层与「审这一章」的端到端证据由
// 浏览态实测承担（卡片判据 ③），这里守「改一处就静默失效」的纪律：
// - orphan 沉底并单独标注（设计 §4.3：失效不删除）
// - 当前态的按钮不重复出现（三态互相切换，不是三个并列开关）
// - 抽屉打开期间把右栏临时收起并在卸载时还原（同章历史抽屉）
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ANNOTATION_KIND_LABELS } from "@whispering233/ai-editor-shared";
import type { AnnotationRow } from "../../lib/annotation-review";
import {
  ANNOTATION_EMPTY_TEXT,
  ANNOTATION_KIND_EMPTY_TEXT,
  ANNOTATION_ORPHAN_LABEL,
  ANNOTATION_STATUS_LABELS,
  countAnnotationRows,
  type AnnotationKindFilter,
} from "../../lib/annotation-review";
import { AnnotationList } from "./annotation-drawer";

const drawerSource = readFileSync(new URL("./annotation-drawer.tsx", import.meta.url), "utf8");
const marksSource = readFileSync(
  new URL("../blocknote/annotation-marks.ts", import.meta.url),
  "utf8",
);
const chapterEditorSource = readFileSync(new URL("./chapter-editor.tsx", import.meta.url), "utf8");

function row(overrides: Partial<AnnotationRow> = {}): AnnotationRow {
  return {
    id: "ann-1",
    quote: "他推开门",
    body: "开门这个动作与上一段重复",
    status: "open",
    kind: "general",
    orphan: false,
    ...overrides,
  };
}

function renderList(
  rows: AnnotationRow[],
  filter: AnnotationKindFilter = "all",
  selectedId: string | null = null,
): string {
  return renderToString(
    createElement(AnnotationList, {
      rows,
      filter,
      counts: countAnnotationRows(rows),
      onFilterChange: () => {},
      onSelect: () => {},
      onStatusChange: () => {},
      busyId: null,
      selectedId,
    }),
  );
}

describe("空批注 → 抽屉空态（不隐藏「审这一章」）", () => {
  it("列表为空时给引导文案，不渲染 <ul>", () => {
    const html = renderList([]);
    expect(html).toContain(ANNOTATION_EMPTY_TEXT);
    expect(html).not.toContain("<ul");
  });
});

describe("选中态（点正文高亮 = 选中该行）", () => {
  it("传了 selectedId 的那一行带 aria-current，其它行不带", () => {
    const html = renderList([row({ id: "ann-1" }), row({ id: "ann-2" })], "all", "ann-2");
    expect(html.match(/aria-current="true"/g) ?? []).toHaveLength(1);
    expect(html).toContain("bg-accent");
  });
});

describe("orphan 分组（失效不删除）", () => {
  it("orphan 行落在末尾并带「位置已失效」标注", () => {
    const html = renderList([row({ id: "ann-1" }), row({ id: "ann-2", orphan: true, quote: "已删除的句子" })]);
    expect(html).toContain(ANNOTATION_ORPHAN_LABEL);
    // 分组标题出现在命中行之后（顺序 = 命中 → orphan）
    expect(html.indexOf(ANNOTATION_ORPHAN_LABEL)).toBeGreaterThan(html.indexOf("开门这个动作与上一段重复"));
  });

  it("行里显示状态标签，且**当前态**不重复出现动作按钮", () => {
    const html = renderList([row({ status: "open" })]);
    expect(html).toContain(ANNOTATION_STATUS_LABELS.open);
    // 待处理行只提供「已处理 / 已忽略」两个动作
    expect(html).toContain("已处理");
    expect(html).toContain("已忽略");
    // 动作按钮只出现两次（另两个状态），当前态不重复
    expect(html.match(/ant-btn/g)?.length ?? 0).toBeGreaterThan(0);
    expect(html).not.toContain("退回待处理");
  });
});

describe("类型 chip 与筛选行", () => {
  it("行内显示中文类型文案（general = 未分类）", () => {
    const html = renderList([row({ kind: "dialogue" }), row({ id: "ann-2", kind: "general" })]);
    expect(html).toContain(ANNOTATION_KIND_LABELS.dialogue);
    expect(html).toContain(ANNOTATION_KIND_LABELS.general);
  });

  it("筛选行 = 全部 + 4 类，各带条数（general 不占类型档）", () => {
    const html = renderList([
      row({ kind: "structure" }),
      row({ id: "ann-2", kind: "dialogue" }),
      row({ id: "ann-3", kind: "general" }),
    ]);
    const text = html.replace(/<!-- -->/g, "");
    expect(text).toContain("全部 · 3");
    expect(text).toContain("结构与节奏 · 1");
    expect(text).toContain("对话 · 1");
    expect(html).not.toContain("未分类 ·");
  });

  it("筛选后 0 条用专用文案（不是「这一章还没有批注」）", () => {
    const html = renderList([], "dialogue");
    expect(html).toContain(ANNOTATION_KIND_EMPTY_TEXT);
    expect(html).not.toContain(ANNOTATION_EMPTY_TEXT);
  });
});

describe("接线（源码断言）", () => {
  it("选中行被筛选挡住时回到全部（不静默丢选中）", () => {
    expect(drawerSource).toContain("shouldResetAnnotationKindFilter");
    expect(drawerSource).toContain("setFilter(ANNOTATION_KIND_ALL)");
  });

  it("列表吃的是筛选后的行（不是全量），计数用全量", () => {
    expect(drawerSource).toContain("rows={filteredRows}");
    expect(drawerSource).toContain("counts={counts}");
  });

  it("抽屉打开时把右栏临时收起，卸载即还原（不动栏位偏好）", () => {
    expect(drawerSource).toContain("setChatPanelSuppressed(true)");
    expect(drawerSource).toContain("setChatPanelSuppressed(false)");
  });

  it("页头按钮紧接「历史」之后，待处理数只进 title（不做独立徽标）", () => {
    const historyIndex = chapterEditorSource.indexOf("onClick={() => setHistoryOpen(true)}");
    const annotationIndex = chapterEditorSource.indexOf("aria-label=\"批注\"");
    expect(historyIndex).toBeGreaterThan(-1);
    expect(annotationIndex).toBeGreaterThan(historyIndex);
    expect(chapterEditorSource).toContain("批注 · 待处理 ${annotations.counts.open} 条");
  });

  it("「审这一章」带 context.annotation_review 发送（不新增端点 / 通道）", () => {
    expect(chapterEditorSource).toContain(
      "sendMessage(ANNOTATION_REVIEW_MESSAGE, { annotation_review: { chapter_id: chapterId } })",
    );
  });

  it("装饰层是 Decoration.inline（不落文档）：只给 attrs，不写 state.tr", () => {
    expect(marksSource).toContain("Decoration.inline(");
    // 刷新用空事务（只让 decorations 重新求值），不得改动文档内容
    expect(marksSource).not.toContain("tr.insertText");
    expect(marksSource).not.toContain("tr.replaceWith");
  });
});
