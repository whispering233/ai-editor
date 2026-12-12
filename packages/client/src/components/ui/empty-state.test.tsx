import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { EmptyState } from "./empty-state";

describe("EmptyState（内部 antd Empty）", () => {
  it("虚线卡 + 灰字说明，且不渲染 antd 插图", () => {
    const html = renderToString(<EmptyState>还没有书，先创建一本</EmptyState>);
    expect(html).toContain("还没有书，先创建一本");
    expect(html).toContain("rounded-lg border border-dashed");
    expect(html).toContain("ant-empty-image");
    expect(html).toMatch(/ant-empty-image[^"]*hidden/);
    expect(html).not.toContain("<svg");
  });

  it("padding 档位与 action 透传", () => {
    const html = renderToString(
      <EmptyState padding="sm" action={<button type="button">新建</button>}>
        空
      </EmptyState>,
    );
    expect(html).toContain("py-10");
    expect(html).toContain("新建");
  });
});
