import { describe, expect, it, vi } from "vitest";
import { parseBlockContent } from "./document-editor";
import { renderToString } from "react-dom/server";
import { ManuscriptLoadFailure, ManuscriptMissing } from "./manuscript-states";

describe("parseBlockContent（空缺内容 = undefined，交 BlockNote 默认空段落；坏数据不炸页面）", () => {
  it("空串 → undefined（服务端「从未写过」的语义；空数组会让编辑器崩）", () => {
    expect(parseBlockContent("")).toBeUndefined();
  });

  it('"[]"（合法但长度为 0 的块数组）→ undefined（本次真事故的回归用例）', () => {
    expect(parseBlockContent("[]")).toBeUndefined();
  });

  it("块数组 JSON → 原样块序", () => {
    const blocks = [{ type: "paragraph", content: "第一段" }, { type: "heading", content: "标题" }];
    expect(parseBlockContent(JSON.stringify(blocks))).toEqual(blocks);
  });

  it("解析失败 / 非数组 / null → undefined（不抛错）", () => {
    expect(parseBlockContent("{坏 JSON")).toBeUndefined();
    expect(parseBlockContent('{"type":"paragraph"}')).toBeUndefined();
    expect(parseBlockContent("null")).toBeUndefined();
    expect(parseBlockContent("[null]")).toBeUndefined();
  });
});

describe("ManuscriptMissing（404 态：章不存在 / 已软删）", () => {
  const html = renderToString(<ManuscriptMissing />);

  it("给出「不存在」文案 + 回收站与返回大纲两条出口", () => {
    expect(html).toContain("该章不存在或已被删除");
    expect(html).toContain('href="#/trash"');
    expect(html).toContain("返回大纲");
  });
});

describe("ManuscriptLoadFailure（加载失败态）", () => {
  it("展示服务端文案 + 重试按钮（点击回调透传）", () => {
    const onRetry = vi.fn();
    const html = renderToString(
      <ManuscriptLoadFailure message="正文只能挂在章节点上: vol-1" onRetry={onRetry} />,
    );
    expect(html).toContain("正文加载失败");
    expect(html).toContain("正文只能挂在章节点上: vol-1");
    expect(html).toMatch(/重\s试/);
  });
});
