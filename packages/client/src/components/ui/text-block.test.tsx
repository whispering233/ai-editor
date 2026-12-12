import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TextBlock } from "./text-block";

function lineCount(html: string): number {
  return (html.match(/select-none/g) ?? []).length;
}

describe("TextBlock · 行号与换行", () => {
  it("按逻辑行编号：`\\n` 决定行数，空行也占一行", () => {
    const html = renderToString(<TextBlock text={"第一行\n\n第三行"} label="示例" />);
    expect(lineCount(html)).toBe(3);
    expect(html).toContain("第一行");
    expect(html).toContain("第三行");
  });

  it("软折的续行不重复编号：单条长文本只有一个行号", () => {
    const long = "很长的单行文本".repeat(50);
    expect(lineCount(renderToString(<TextBlock text={long} label="长行" />))).toBe(1);
  });

  it("缺省软折（`whitespace-pre-wrap`）；关掉 = 逐行不折（`whitespace-pre`）", () => {
    expect(renderToString(<TextBlock text="a" label="a" />)).toContain("whitespace-pre-wrap");
    const nowrap = renderToString(<TextBlock text="a" label="a" defaultWrap={false} />);
    expect(nowrap).toContain("whitespace-pre");
    expect(nowrap).not.toContain("whitespace-pre-wrap");
  });

  it("行号不进读屏也不进选区（`aria-hidden` + `select-none`），正文原样输出", () => {
    const html = renderToString(<TextBlock text="原样 <b>不解析</b>" label="原文" />);
    expect(html).toContain("原样 &lt;b&gt;不解析&lt;/b&gt;");
    expect(html).toContain('aria-hidden="true"');
  });
});

describe("TextBlock · 壳与复制入口", () => {
  it("壳 = 描边 + 淡底 + 6px 圆角（与它替换掉的裸 `pre` 同档，迁移零像素漂移）", () => {
    const html = renderToString(<TextBlock text="a" label="a" />);
    for (const cls of ["rounded-md", "border-border", "bg-muted/40", "font-mono", "text-xs", "max-h-96"]) {
      expect(html).toContain(cls);
    }
  });

  it("调用点给 `className` 时与壳串合并（外边距 / 网格位置由调用点决定）", () => {
    const html = renderToString(<TextBlock text="a" label="a" className="mt-2" />);
    expect(html).toContain("mt-2");
    expect(html).toContain("rounded-md");
  });

  it("不传 `onCopy` 就没有复制按钮（避免与块外的复制入口重复）", () => {
    expect(renderToString(<TextBlock text="a" label="a" />)).not.toMatch(/复\s*制/);
  });

  it("传了 `onCopy` 才渲染复制按钮", () => {
    expect(renderToString(<TextBlock text={"a\nb"} label="a" onCopy={() => {}} />)).toMatch(/复\s*制/);
  });

  it("`label` 进 `aria-label`（读屏与测试定位同一个名）", () => {
    expect(renderToString(<TextBlock text="a" label="工具声明" />)).toContain('aria-label="工具声明"');
  });
});