// 副大纲详情内容体的 SSR 走查（仓内无 jsdom：`react-dom/server` 直渲染内容体）。
// 契约依据 = DESIGN.md `deduction-page`「副大纲详情」：
// 继承段只读（破损换错误条）、生成章可编辑且可删、**已提升整页只读**（字段 disabled / 无删除按钮 /
// 页内说明）、提升入口先禁用（K10）。
// dirty → 离开确认走 `useUnsavedGuard`（本组件是持有脏表单的叶子，注册点在这里），
// 判定本身由 `lib/deduction-draft` 的 `deductionDraftDirty` 覆盖（见同名 lib 测试）。
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DeductionDraft, DeductionInherited } from "@whispering233/ai-editor-shared";
import { DeductionDraftForm, type DeductionDraftFormProps } from "./deduction-draft-detail";
import { deductionDraftChaptersForm } from "@/lib/deduction-draft";

const DRAFT: DeductionDraft = {
  id: "df-1",
  name: "下一卷",
  anchor: { kind: "outline", chapter_id: "ch-0" },
  chapters: [
    { id: "ch-1", title: "雪夜出走", summary: "主角被逐出师门", function: "turn", tension: "high", tags: ["主线"] },
    { id: "ch-2", title: "旧盟友", summary: "" },
  ],
  promotedAt: null,
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
};

const INHERITED: DeductionInherited = {
  kind: "outline",
  nodes: [
    { id: "vol-1", title: "第一卷", type: "volume" },
    { id: "ch-0", title: "序章", type: "chapter" },
  ],
};

/** SSR 在相邻文本节点之间插 `<!-- -->`——断言前归一掉 */
function render(overrides: Partial<DeductionDraftFormProps> = {}): string {
  return renderToString(
    <DeductionDraftForm
      draft={DRAFT}
      inherited={INHERITED}
      upstreamDraftName={null}
      chapters={deductionDraftChaptersForm(DRAFT)}
      readOnly={false}
      dirty={false}
      saving={false}
      saveError={null}
      onChangeChapter={() => {}}
      onRemoveChapter={() => {}}
      onSave={() => {}}
      {...overrides}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

/** 包含某段文字（或匹配某个模式）的那个元素起始标签（`<input … value="雪夜出走"` / `<button … aria-label="删除第1章"`） */
function tagBefore(html: string, needle: string | RegExp, tag: "input" | "button" | "textarea"): string {
  const index = typeof needle === "string" ? html.indexOf(needle) : html.search(needle);
  expect(index).toBeGreaterThan(-1);
  const start = html.lastIndexOf(`<${tag}`, index);
  expect(start).toBeGreaterThan(-1);
  return html.slice(start, index);
}

describe("继承段（只读）", () => {
  it("列到起点章为止的章，行尾说明不可编辑", () => {
    const html = render();
    expect(html).toContain("起点之前的章");
    expect(html).toContain("序章");
    // 卷只是层级背景，不占行
    expect(html).not.toContain("第一卷");
    expect(html).toContain("来自主大纲 / 上游副大纲，不可在此编辑");
    expect(html).toContain("第1章");
  });

  it("锚点破损：整段换成错误条（不渲染继承行）", () => {
    const html = render({ inherited: { kind: "outline", nodes: [], broken: true } });
    expect(html).toContain("起点已失效");
    expect(html).not.toContain("起点之前的章");
    expect(html).not.toContain("序章");
  });
});

describe("生成章：可编辑、可删", () => {
  it("每章一张卡（第N章）+ 标题 / 摘要 / 两个枚举 / 标签编辑器", () => {
    const html = render();
    expect(html).toContain("第1章");
    expect(html).toContain("第2章");
    expect(html).toContain('value="雪夜出走"');
    expect(html).toContain("主角被逐出师门");
    expect(html).toContain("回车续行");
    expect(html).toContain("主线");
  });

  it("未提升：每章一枚删除按钮（可删 = draft 的自由度）", () => {
    const html = render();
    expect(html.split('aria-label="删除第1章"').length - 1).toBe(1);
    expect(html.split('aria-label="删除第2章"').length - 1).toBe(1);
  });

  it("保存按钮：未改动禁用、脏了可点；提升先禁用（K10）", () => {
    const clean = render();
    expect(tagBefore(clean, /保\s*存/, "button")).toContain("disabled");
    const dirty = render({ dirty: true });
    expect(tagBefore(dirty, /保\s*存/, "button")).not.toContain("disabled");
    for (const html of [clean, dirty]) {
      expect(html).toContain("提升为主大纲（K10 实现）");
      // 用 `>提升为主大纲` 定位**文本节点**：`title` 属性里也有同一串字，
      // 直接搜字符串会命中属性、切出一条残缺的开标签（曾如此误判）。
      expect(tagBefore(html, ">提升为主大纲", "button")).toContain("disabled");
    }
  });

  it("保存失败：错误落在按钮上方", () => {
    expect(render({ saveError: "生成章不属于该副大纲: ch-9" })).toContain(
      "生成章不属于该副大纲: ch-9",
    );
  });
});

describe("已提升：整页只读", () => {
  const html = render({ readOnly: true, draft: { ...DRAFT, promotedAt: "2026-11-02T00:00:00Z" } });

  it("页内一行说明 + 字段逐个 disabled + 删除按钮不渲染", () => {
    expect(html).toContain("已提升到主大纲，内容已冻结");
    expect(tagBefore(html, 'value="雪夜出走"', "input")).toContain("disabled");
    expect(tagBefore(html, "主角被逐出师门", "textarea")).toContain("disabled");
    expect(html).not.toContain("删除第1章");
    expect(html).not.toContain("回车续行");
    // 标签降级为只读文本
    expect(html).toContain("主线");
  });

  it("保存禁用（服务端对已提升 draft 的 PATCH 一律 400）", () => {
    expect(tagBefore(html, /保\s*存/, "button")).toContain("disabled");
  });
});

describe("未保存守卫：注册点在叶子（源码守卫的补充断言，见同名 .guard.test.ts）", () => {
  it("已提升 = 不注册守卫（只读表单不可能脏）", () => {
    // 组件内部用 `useUnsavedGuard(dirty && !readOnly, …)`；只读态 dirty 恒 false，进不了确认分支
    expect(render({ readOnly: true })).toContain("已提升到主大纲");
  });
});