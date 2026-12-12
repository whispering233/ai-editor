import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type {
  DeductionDraft,
  DeductionInherited,
  DeductionPromoteRes,
  OutlineTree,
} from "@whispering233/ai-editor-shared";
import { DeductionDraftForm, type DeductionDraftFormProps } from "./deduction-draft-detail";
import { deductionDraftChaptersForm } from "@/lib/deduction-draft";
import { promoteResultView } from "@/lib/deduction-promote";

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

const PROMOTED_TREE: OutlineTree = {
  id: "root",
  type: "root",
  schemaVersion: 1,
  children: [
    {
      id: "vol-1",
      type: "volume",
      title: "第一卷 风起",
      updatedAt: "t",
      children: [
        { id: "ch-0", type: "chapter", title: "序章", updatedAt: "t" },
        { id: "ch-1", type: "chapter", title: "雪夜出走", updatedAt: "t" },
        { id: "ch-2", type: "chapter", title: "旧盟友", updatedAt: "t" },
        { id: "ch-3", type: "chapter", title: "收束", updatedAt: "t" },
      ],
    },
  ],
};

const PROMOTE_RES: DeductionPromoteRes = {
  alreadyPromoted: false,
  promoted: [
    { draftId: "df-1", name: "下一卷", createdNodeIds: ["ch-1", "ch-2"], volumeId: "vol-1" },
  ],
  nodes: [
    { id: "ch-1", type: "chapter", title: "雪夜出走", updatedAt: "t" },
    { id: "ch-2", type: "chapter", title: "旧盟友", updatedAt: "t" },
  ],
};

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
      promoting={false}
      promoteBlockedReason={null}
      promoteError={null}
      promoteResult={null}
      onChangeChapter={() => {}}
      onRemoveChapter={() => {}}
      onSave={() => {}}
      onPromote={() => {}}
      {...overrides}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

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

  it("保存按钮：未改动禁用、脏了可点；提升可点（两个入口共用禁用判据）", () => {
    const clean = render();
    expect(tagBefore(clean, /保\s*存/, "button")).toContain("disabled");
    const dirty = render({ dirty: true });
    expect(tagBefore(dirty, /保\s*存/, "button")).not.toContain("disabled");
    expect(tagBefore(clean, ">提升为主大纲", "button")).not.toContain("disabled");
  });

  it("提升不可点：理由进 `title`（已提升 / 起点失效都禁用）", () => {
    const html = render({ promoteBlockedReason: "起点已失效，无法提升" });
    const tag = tagBefore(html, ">提升为主大纲", "button");
    expect(tag).toContain("disabled");
    expect(tag).toContain("起点已失效，无法提升");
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
    expect(html).toContain("主线");
  });

  it("保存禁用（服务端对已提升 draft 的 PATCH 一律 400）", () => {
    expect(tagBefore(html, /保\s*存/, "button")).toContain("disabled");
  });
});

describe("提升的结果条（成功后 / 幂等命中）", () => {
  it("已落地 + 卷名 + 落地清单（第N章 标题，可行跳 #/outline/:id）", () => {
    const html = render({ promoteResult: promoteResultView(PROMOTE_RES, PROMOTED_TREE) });
    const resultAt = html.indexOf("已落地");
    expect(resultAt).toBeGreaterThan(-1);
    const resultHtml = html.slice(resultAt);
    expect(resultHtml).toContain("第一卷 风起");
    expect(resultHtml).toContain("第2章");
    expect(resultHtml).toContain("第3章");
    expect(resultHtml).toContain('href="#/outline/ch-1"');
    expect(resultHtml).toContain('href="#/outline/ch-2"');
    expect(resultHtml).not.toContain("连带提升了上游副大纲");
  });

  it("链式：按 `promoted[]` 顺序列出每段（副大纲名 + 落地章数）", () => {
    const chained: DeductionPromoteRes = {
      ...PROMOTE_RES,
      promoted: [
        { draftId: "df-up", name: "上游", createdNodeIds: ["ch-1"], volumeId: "vol-1" },
        { draftId: "df-1", name: "下一卷", createdNodeIds: ["ch-2"], volumeId: "vol-1" },
      ],
    };
    const html = render({ promoteResult: promoteResultView(chained, PROMOTED_TREE) });
    expect(html).toContain("连带提升了上游副大纲");
    const upstream = html.indexOf("上游");
    const self = html.indexOf("下一卷");
    expect(upstream).toBeGreaterThan(-1);
    expect(self).toBeGreaterThan(upstream);
    expect(html).toContain("1 章");
  });

  it("幂等命中（alreadyPromoted: true）：结果条照常渲染，无错误条", () => {
    const html = render({
      promoteResult: promoteResultView({ ...PROMOTE_RES, alreadyPromoted: true }, PROMOTED_TREE),
    });
    expect(html).toContain("已落地");
    expect(html).toContain('href="#/outline/ch-1"');
    expect(html).not.toContain("border-destructive/30");
    expect(html).not.toContain("已提升过");
  });
});

describe("提升的错误面", () => {
  it("锚点破损：错误条在人话文案 + 指路大纲页；页面仍可编辑（未转只读）", () => {
    const html = render({
      promoteError: { kind: "anchor", message: "起点已失效：副大纲或起点章 / 卷已被彻底删除" },
    });
    expect(html).toContain("起点已失效：副大纲或起点章 / 卷已被彻底删除");
    expect(html).toContain('href="#/outline"');
    expect(html).toContain("去大纲页");
    expect(tagBefore(html, 'value="雪夜出走"', "input")).not.toContain("disabled");
    expect(html).toContain('aria-label="删除第1章"');
    expect(html).not.toContain("已提升到主大纲，内容已冻结");
  });

  it("祖先卷在回收站：同一条错误条（文案不同，仍指路大纲页）", () => {
    const html = render({ promoteError: { kind: "ancestor", message: "起点所在卷已在回收站" } });
    expect(html).toContain("起点所在卷已在回收站");
    expect(html).toContain('href="#/outline"');
  });

  it("其它错误（网络 / 500）：错误条 + 重试按钮，不给指路链接", () => {
    const html = render({ promoteError: { kind: "other", message: "提升失败，请重试" } });
    expect(html).toContain("提升失败，请重试");
    expect(html).toContain("重试");
    expect(html).not.toContain('href="#/outline"');
  });
});

describe("提升在途：只给 loading（不叠 disabled）", () => {
  it("提交中：按钮带 `ant-btn-loading` 且不带 `disabled`", () => {
    const tag = tagBefore(render({ promoting: true }), ">提升为主大纲", "button");
    expect(tag).toContain("ant-btn-loading");
    expect(tag).not.toContain("disabled");
  });
});

describe("未保存守卫：注册点在叶子（源码守卫的补充断言，见同名 .guard.test.ts）", () => {
  it("已提升 = 不注册守卫（只读表单不可能脏）", () => {
    expect(render({ readOnly: true })).toContain("已提升到主大纲");
  });
});