// 根首页「读不出的工作区」提示条（SSR 走查）：仓内无 jsdom，纯展示件用 `react-dom/server` 断言。
// 三个行为：空列表不占位、单条给目录名 + 路径 + 重试、多条逐条列出（原始错误只在 title）。
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UnreadableShelfBanner } from "./unreadable-banner";

const noop = () => {};

/** SSR 会在相邻文本节点间插 `<!-- -->`（“有 1 个”会被拆成多段）——断文本前先剥掉 */
const text = (html: string) => html.replace(/<!-- -->/g, "");

const one = [{ name: "坏书", path: "C:/root/books/坏书", reason: "Unexpected token }" }];

describe("UnreadableShelfBanner", () => {
  it("无坏书 → 不渲染", () => {
    expect(renderToString(<UnreadableShelfBanner items={[]} onRetry={noop} />)).toBe("");
  });

  it("单条 → 目录名 / 路径 / 重试；原始错误进 title", () => {
    const html = renderToString(<UnreadableShelfBanner items={one} onRetry={noop} />);
    expect(text(html)).toContain("有 1 个工作区");
    expect(html).toContain("坏书");
    expect(html).toContain("C:/root/books/坏书");
    expect(html).toContain("重 试");
    expect(html).toContain("Unexpected token }");
  });

  it("多条 → 逐条渲染", () => {
    const html = renderToString(
      <UnreadableShelfBanner
        items={[...one, { name: "结构坏", path: "C:/root/books/结构坏", reason: "顶层结构不符" }]}
        onRetry={noop}
      />,
    );
    expect(text(html)).toContain("有 2 个工作区");
    expect(html).toContain("坏书");
    expect(html).toContain("结构坏");
  });
});