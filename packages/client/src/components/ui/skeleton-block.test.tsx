import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SkeletonBlock } from "./skeleton-block";

function rowCount(html: string): number {
  return (html.match(/animate-pulse/g) ?? []).length;
}

describe("SkeletonBlock · 行数与壳串", () => {
  it("缺省 3 行", () => {
    expect(rowCount(renderToString(<SkeletonBlock />))).toBe(3);
  });

  it("`rows` 决定行数（现网只有 3 与 5）", () => {
    expect(rowCount(renderToString(<SkeletonBlock rows={5} />))).toBe(5);
    expect(rowCount(renderToString(<SkeletonBlock rows={1} />))).toBe(1);
  });

  it("壳串 = 描边卡 + 16px 内边距 + 行距 12px，圆角 8px（与 `card` 同值）", () => {
    const html = renderToString(<SkeletonBlock />);
    expect(html).toContain("space-y-3 rounded-lg border border-border p-4");
    for (const cls of ["space-y-3", "rounded-lg", "border-border", "p-4"]) {
      expect(html).toContain(cls);
    }
    expect(html).not.toContain("rounded-md");
  });

  it("行样式单源 = `skeletonClass`（不复制 animate-pulse / rounded / bg-muted 的实现细节）", () => {
    const html = renderToString(<SkeletonBlock rows={2} />);
    expect(html).toContain("animate-pulse");
    expect(html).toContain("h-9");
  });

  it("调用点附加类与壳串合并（网格 / 外边距由调用点给）", () => {
    const html = renderToString(<SkeletonBlock className="mt-2 md:col-span-2" />);
    expect(html).toContain("mt-2");
    expect(html).toContain("md:col-span-2");
  });
});
