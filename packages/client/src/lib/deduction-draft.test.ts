// 副大纲详情的表单模型（`lib/deduction-draft`）单测：契约 = DESIGN.md `deduction-page`「副大纲详情」+
// `docs/api/140-api-deduction.md`「PATCH /deduction/drafts/:id」（部分合并；缺省的章 = 删除）。
//
// 覆盖：dirty 判定（改字段 / 删章为脏，trim 与末尾空标签不算脏）、PATCH 条目的删键口径、
// 已提升判定、页头继承文案、存为副大纲的默认名与禁用理由。
import { describe, expect, it } from "vitest";
import { MAX_DEDUCTION_NAME_CHARS } from "@whispering233/ai-editor-shared";
import type { DeductionDraft, DeductionDraftChapter } from "@whispering233/ai-editor-shared";
import {
  deductionDraftChaptersForm,
  deductionDraftDirty,
  deductionDraftPatchChapters,
  defaultDraftName,
  draftAnchorText,
  draftChapterToForm,
  isDraftPromoted,
  normalizeDraftChapterTags,
  saveAsDraftBlockedReason,
  type DeductionDraftChapterForm,
} from "./deduction-draft";

const CHAPTER_ONE: DeductionDraftChapter = {
  id: "ch-1",
  title: "雪夜出走",
  summary: "主角被逐出师门",
  function: "turn",
  tension: "high",
  tags: ["主线"],
};

const CHAPTER_TWO: DeductionDraftChapter = { id: "ch-2", title: "旧盟友", summary: "" };

function draft(chapters: DeductionDraftChapter[] = [CHAPTER_ONE, CHAPTER_TWO]): DeductionDraft {
  return {
    id: "df-1",
    name: "下一卷",
    anchor: { kind: "outline", chapter_id: "ch-0" },
    chapters,
    promotedAt: null,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  };
}

/** 表单（详情 → 表单）的浅拷贝改写：只改第 index 章 */
function withChapter(
  forms: DeductionDraftChapterForm[],
  index: number,
  patch: Partial<DeductionDraftChapterForm>,
): DeductionDraftChapterForm[] {
  return forms.map((form, i) => (i === index ? { ...form, ...patch } : form));
}

describe("dirty 判定（与保存同一份归一：trim / 空数组归一掉）", () => {
  it("原样不动不算脏；改了标题算脏", () => {
    const forms = deductionDraftChaptersForm(draft());
    expect(deductionDraftDirty(draft().chapters, forms)).toBe(false);
    expect(deductionDraftDirty(draft().chapters, withChapter(forms, 0, { title: "雪夜出逃" }))).toBe(
      true,
    );
  });

  it("删掉一章算脏（PATCH 的「缺省 = 删除」靠数组长度差表达）", () => {
    const forms = deductionDraftChaptersForm(draft());
    expect(deductionDraftDirty(draft().chapters, forms.slice(0, 1))).toBe(true);
  });

  it("末尾空标签行 / 摘要首尾空白 不算脏（TagsEditor 续输留空是常态）", () => {
    const forms = deductionDraftChaptersForm(draft());
    expect(deductionDraftDirty(draft().chapters, withChapter(forms, 0, { tags: ["主线", "  "] }))).toBe(
      false,
    );
    expect(deductionDraftDirty(draft().chapters, withChapter(forms, 0, { summary: "  主角被逐出师门 " }))).toBe(
      false,
    );
  });

  it("改枚举 / 加标签算脏", () => {
    const forms = deductionDraftChaptersForm(draft());
    expect(deductionDraftDirty(draft().chapters, withChapter(forms, 0, { tension: "low" }))).toBe(true);
    expect(deductionDraftDirty(draft().chapters, withChapter(forms, 0, { tags: ["主线", "支线"] }))).toBe(
      true,
    );
  });
});

describe("PATCH 条目：部分合并的删键口径", () => {
  it("恒传 id / title / summary；标签为空数组时删键；未设置的枚举不传（服务端保留原值）", () => {
    const [one, two] = deductionDraftPatchChapters(deductionDraftChaptersForm(draft()));
    expect(one).toEqual({
      id: "ch-1",
      title: "雪夜出走",
      summary: "主角被逐出师门",
      function: "turn",
      tension: "high",
      tags: ["主线"],
    });
    expect(two).toEqual({ id: "ch-2", title: "旧盟友", summary: "" });
  });

  it("删章 = 少一项（不发删除标记）", () => {
    const forms = deductionDraftChaptersForm(draft());
    expect(deductionDraftPatchChapters(forms.slice(0, 1)).map((one) => one.id)).toEqual(["ch-1"]);
  });

  it("标签归一：trim + 丢空串（`nodeTagsSchema` 不接受空标签）", () => {
    expect(normalizeDraftChapterTags([" 主线 ", "", "  "])).toEqual(["主线"]);
  });
});

describe("已提升 / 页头文案", () => {
  it("promotedAt 非空 = 只读", () => {
    expect(isDraftPromoted(draft())).toBe(false);
    expect(isDraftPromoted({ ...draft(), promotedAt: "2026-11-02T00:00:00Z" })).toBe(true);
  });

  it("继承文案：主大纲 / 上游副大纲 / 锚点破损三态", () => {
    const inherited = {
      kind: "outline" as const,
      nodes: [
        { id: "vol-1", title: "第一卷", type: "volume" as const },
        { id: "ch-0", title: "序章", type: "chapter" as const },
      ],
    };
    expect(draftAnchorText(draft().anchor, inherited, null)).toBe("继承自主大纲 · 到「序章」");
    expect(
      draftAnchorText({ kind: "draft", draft_id: "df-0", chapter_id: "ch-9" }, inherited, "上游甲"),
    ).toBe("继承自上游甲 · 到「序章」");
    expect(
      draftAnchorText(
        { kind: "draft", draft_id: "df-gone", chapter_id: "ch-9" },
        { kind: "draft", nodes: [], broken: true },
        null,
      ),
    ).toBe("起点已失效");
  });

  it("卷锚点算主大纲：空卷到卷名，非空卷到末章；不落「上游副大纲」", () => {
    const volume = { kind: "outline" as const, nodes: [{ id: "vol-1", title: "第一卷", type: "volume" as const }] };
    expect(draftAnchorText({ kind: "volume", volume_id: "vol-1" }, volume, null)).toBe(
      "继承自主大纲 · 到「第一卷」",
    );
    const nonEmpty = {
      kind: "outline" as const,
      nodes: [
        { id: "vol-1", title: "第一卷", type: "volume" as const },
        { id: "ch-2", title: "第二章", type: "chapter" as const },
      ],
    };
    expect(draftAnchorText({ kind: "volume", volume_id: "vol-1" }, nonEmpty, null)).toBe(
      "继承自主大纲 · 到「第二章」",
    );
  });
});

describe("存为副大纲：默认名与禁用理由", () => {
  it("默认名 = 推演名 + 轮次；超长时优先保住轮次后缀并截到 shared 上限", () => {
    expect(defaultDraftName("第三卷主线", 2)).toBe("第三卷主线 · 第2轮");
    const long = defaultDraftName("长".repeat(MAX_DEDUCTION_NAME_CHARS), 10);
    expect(long.endsWith(" · 第10轮")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(MAX_DEDUCTION_NAME_CHARS);
  });

  it("禁用理由：详情未到 / 生成中 / 末轮未选 → 各自一句话；都就绪 = null", () => {
    expect(
      saveAsDraftBlockedReason({ sessionLoaded: false, generating: false, leafCandidateId: null }),
    ).toContain("还没加载完");
    expect(
      saveAsDraftBlockedReason({ sessionLoaded: true, generating: true, leafCandidateId: "dc-1" }),
    ).toContain("生成中");
    expect(
      saveAsDraftBlockedReason({ sessionLoaded: true, generating: false, leafCandidateId: null }),
    ).toContain("选一条候选");
    expect(
      saveAsDraftBlockedReason({ sessionLoaded: true, generating: false, leafCandidateId: "dc-1" }),
    ).toBeNull();
  });
});

describe("章 → 表单", () => {
  it("tags 缺省回落空数组；id 原样带（不可编辑）", () => {
    expect(draftChapterToForm(CHAPTER_TWO)).toEqual({
      id: "ch-2",
      title: "旧盟友",
      summary: "",
      function: undefined,
      tension: undefined,
      tags: [],
    });
  });
});