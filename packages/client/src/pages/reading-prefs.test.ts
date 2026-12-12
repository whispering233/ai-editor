import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("./Reading.tsx", import.meta.url), "utf8");
const css = readFileSync(
  new URL("../components/blocknote/blocknote.css", import.meta.url),
  "utf8",
);

function readingSurfaceRule(): string {
  const start = css.indexOf(".reading-surface {\n  background-color");
  expect(start).toBeGreaterThan(-1);
  const end = css.indexOf("}", start);
  expect(end).toBeGreaterThan(start);
  return css.slice(start, end);
}

describe("阅读页排版：CSS 变量在阅读容器上真正有消费者", () => {
  it("`.reading-surface` 消费字体 / 字号 / 行高 / 纸张四个变量（只差 fallback 不算）", () => {
    const rule = readingSurfaceRule();
    for (const variable of [
      "--writing-font",
      "--writing-font-size",
      "--writing-line-height",
      "--paper-bg",
    ]) {
      expect(rule, `缺少消费者：${variable}`).toContain(variable);
    }
  });

  it("纹理两档（ruled / grid）都覆盖阅读容器，并与写作面共用纹理间距常量（只声明一次）", () => {
    expect(css).toContain('.reading-surface[data-writing-paper="ruled"]');
    expect(css).toContain('.reading-surface[data-writing-paper="grid"]');
    expect(css.match(/--writing-paper-step:\s*28px/g)?.length).toBe(1);
  });

  it("阅读容器不套段首缩进（阅读列用段间距，不应用 data-writing-indent）", () => {
    expect(css).not.toContain(".reading-surface[data-writing-indent");
  });
});

describe("阅读页排版：页面把偏好挂到容器上", () => {
  it("取同一份写作面偏好，并挂 `toWritingCssVars` + `data-writing-paper`", () => {
    expect(page).toContain("useWritingPrefs()");
    expect(page).toContain("toWritingCssVars(writingPrefs)");
    expect(page).toContain("data-writing-paper={writingPrefs.paperTexture}");
    expect(page).toContain("reading-surface");
    expect(page).not.toContain("data-writing-indent");
  });
});
