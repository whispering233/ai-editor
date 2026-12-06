// 阅读页纯函数单测（契约 = docs/ui/DESIGN.md `reading-page`）：
// 正文块切分（Markdown 投影 → 标题 / 段落）、目录分组（可见卷 / 章、跨卷连续编号）、
// 正文四态（**404 ≠ 空章**：错误优先于空态）。
import { describe, expect, it } from "vitest";
import type { OutlineTree } from "@whispering233/ai-editor-shared";
import { buildReadingToc, readingBlocks, readingViewState } from "./reading";

/** 造树：卷1（第1章、第2章）、卷2（第3章）+ 存量根级章 */
function tree(): OutlineTree {
  const chapter = (id: string, title: string) => ({
    id,
    type: "chapter" as const,
    title,
    updatedAt: "t",
  });
  return {
    id: "root",
    type: "root",
    schemaVersion: 1,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updatedAt: "t",
        children: [chapter("ch-1", "雪夜"), chapter("ch-2", "旧盟")],
      },
      {
        id: "vol-2",
        type: "volume",
        title: "第二卷",
        updatedAt: "t",
        children: [chapter("ch-3", "归途")],
      },
      chapter("ch-9", "根级章"),
    ],
  };
}

describe("readingBlocks（content_text → 标题 / 段落两种块）", () => {
  it("纯文本按行成段；纯空白行丢弃", () => {
    expect(readingBlocks("第一段\n\n  \n第二段\n")).toEqual([
      { kind: "paragraph", text: "第一段" },
      { kind: "paragraph", text: "第二段" },
    ]);
  });

  it("Windows 换行归一（\\r\\n / 裸 \\r 都按一行切）", () => {
    expect(readingBlocks("甲\r\n乙\r丙")).toEqual([
      { kind: "paragraph", text: "甲" },
      { kind: "paragraph", text: "乙" },
      { kind: "paragraph", text: "丙" },
    ]);
  });

  it("`#`～`######` + 空格 = 标题（去标记，保留层级）；文字原样", () => {
    expect(readingBlocks("# 第一章\n\n## 小节\n\n正文")).toEqual([
      { kind: "heading", level: 1, text: "第一章" },
      { kind: "heading", level: 2, text: "小节" },
      { kind: "paragraph", text: "正文" },
    ]);
    expect(readingBlocks("###### 六")).toEqual([{ kind: "heading", level: 6, text: "六" }]);
  });

  it("`#` 后没有空格（不是 Markdown 标题）按段落显示；只有 `#` 的退化行丢弃", () => {
    expect(readingBlocks("#不是标题")).toEqual([{ kind: "paragraph", text: "#不是标题" }]);
    expect(readingBlocks("###\n正文")).toEqual([{ kind: "paragraph", text: "正文" }]);
  });

  it("行内标记按原文保留（不做富文本解析）", () => {
    expect(readingBlocks("**粗** 与 `码`")).toEqual([
      { kind: "paragraph", text: "**粗** 与 `码`" },
    ]);
  });

  it("空串 / 全空白 → 空数组", () => {
    expect(readingBlocks("")).toEqual([]);
    expect(readingBlocks("  \n\n\t\n")).toEqual([]);
  });
});

describe("buildReadingToc（可见卷 / 章；编号跨卷连续）", () => {
  it("卷分组 + 卷号章号 + 根级章单列，阅读顺序与编号一致", () => {
    const toc = buildReadingToc(tree());
    expect(toc.volumes.map((volume) => [volume.id, volume.label, volume.title])).toEqual([
      ["vol-1", "第1卷", "第一卷"],
      ["vol-2", "第2卷", "第二卷"],
    ]);
    expect(toc.volumes[0]?.chapters.map((chapter) => [chapter.id, chapter.label])).toEqual([
      ["ch-1", "第1章"],
      ["ch-2", "第2章"],
    ]);
    expect(toc.volumes[1]?.chapters.map((chapter) => chapter.id)).toEqual(["ch-3"]);
    expect(toc.rootChapters.map((chapter) => [chapter.id, chapter.label])).toEqual([
      ["ch-9", "第4章"],
    ]);
    expect(toc.chapters.map((chapter) => chapter.id)).toEqual(["ch-1", "ch-2", "ch-3", "ch-9"]);
  });

  it("软删章 / 软删卷整棵跳过（编号不复用已删位置）", () => {
    const base = tree();
    const withDeleted: OutlineTree = {
      ...base,
      children: [
        {
          ...base.children[0],
          children: [
            { ...(base.children[0] as { children: unknown[] }).children[0] as object, deleted: true },
          ],
        } as OutlineTree["children"][number],
        base.children[1]!,
      ],
    };
    const toc = buildReadingToc(withDeleted);
    expect(toc.chapters.map((chapter) => chapter.id)).toEqual(["ch-3"]);
    expect(toc.volumes[0]?.chapters).toEqual([]); // 空卷仍占卷号（与大纲徽标同口径）
    expect(toc.volumes[0]?.label).toBe("第1卷");
  });

  it("null / 空树 → 空目录", () => {
    expect(buildReadingToc(null)).toEqual({ rootChapters: [], volumes: [], chapters: [] });
  });
});

describe("readingViewState（错误优先：404 不降级成空章）", () => {
  it("有错误 → error（即使已拿到文本也不显示正文）", () => {
    expect(readingViewState({ loading: false, error: "章节不存在或已删除", text: "旧正文" })).toEqual({
      kind: "error",
      message: "章节不存在或已删除",
    });
  });

  it("加载中 / 尚未拿到响应 → loading", () => {
    expect(readingViewState({ loading: true, error: null, text: null }).kind).toBe("loading");
    expect(readingViewState({ loading: false, error: null, text: null }).kind).toBe("loading");
  });

  it("200 + 空串（或全空白）→ empty（只有这一种是「还没有正文」）", () => {
    expect(readingViewState({ loading: false, error: null, text: "" }).kind).toBe("empty");
    expect(readingViewState({ loading: false, error: null, text: "\n\n" }).kind).toBe("empty");
  });

  it("有内容 → content（块与 readingBlocks 一致）", () => {
    expect(readingViewState({ loading: false, error: null, text: "# 一\n正文" })).toEqual({
      kind: "content",
      blocks: [
        { kind: "heading", level: 1, text: "一" },
        { kind: "paragraph", text: "正文" },
      ],
    });
  });
});
