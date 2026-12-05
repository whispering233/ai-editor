// 通用 TextDiff 的 SSR 走查（仓内无 jsdom；交互只由源码断言 / 浏览器像素承担）
// 契约：docs/ui/DESIGN.md §Components「text-diff」。
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TextDiff, type TextDiffProps } from "./text-diff";

function render(props: Partial<TextDiffProps> & Pick<TextDiffProps, "oldText" | "newText">): string {
  // SSR 会在相邻文本节点间插 `<!-- -->`（`+{0} · -{0}`），断言前去掉，避免把 React 实现细节写进契约
  return renderToString(createElement(TextDiff, { ariaLabel: "与当前正文的差异", ...props })).replace(
    /<!-- -->/g,
    "",
  );
}

describe("TextDiff（通用 unified diff）", () => {
  it("两段相同 → 一致文案；行级计数为 0", () => {
    const html = render({ oldText: "甲", newText: "甲", identicalText: "与当前正文完全一致" });
    expect(html).toContain("与当前正文完全一致");
    expect(html).toContain("+0 · -0");
  });

  it("增删行带 + / - 前缀与可访问分组名", () => {
    const html = render({ oldText: "甲\n乙", newText: "甲\n丙" });
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="与当前正文的差异"');
    expect(html).toContain(">+<");
    expect(html).toContain(">-<");
  });

  it("超过 maxChars → 只显示上限提示，不渲染 diff 行", () => {
    const html = render({ oldText: "abc", newText: "abc", maxChars: 2 });
    expect(html).toContain("内容过大");
    expect(html).toContain("旧版 3 字 / 当前 3 字");
    expect(html).not.toContain('role="group"');
  });

  it("超过 maxRows → 只显示行数上限提示，不渲染 diff 行", () => {
    const html = render({ oldText: "1\n2\n3\n4", newText: "一\n二\n三\n四", maxRows: 2 });
    expect(html).toContain("差异行过多");
    expect(html).toContain("上限 2 行");
    expect(html).not.toContain('role="group"');
  });

  it("copyOld 回调存在时才渲染复制按钮，文案可覆盖", () => {
    const without = render({ oldText: "甲", newText: "乙" });
    expect(without).not.toContain("复制旧版本");
    const withCopy = render({
      oldText: "甲",
      newText: "乙",
      copyOld: () => {},
      copyOldLabel: "复制内置原文",
    });
    expect(withCopy).toContain("复制内置原文");
  });
});