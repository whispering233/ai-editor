// 阅读页排版接线守卫（契约 = docs/ui/DESIGN.md `reading-page`「排版复用写作面偏好」）。
//
// 这条链路有三段：偏好 → CSS 变量（hooks/use-writing-prefs）→ 消费者（blocknote.css 的 `.reading-surface`）
// → 挂载（Reading.tsx）。任意一段断开都只是「白底 + 默认字体」，功能测试仍全绿——故在这里做源码级断言。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("./Reading.tsx", import.meta.url), "utf8");
const css = readFileSync(
  new URL("../components/blocknote/blocknote.css", import.meta.url),
  "utf8",
);

/** 取 `.reading-surface { … }` 这一条声明（第一处 = 常量块，第二处 = 排版块；按标题定位排版块） */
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
    // 常量字符串只出现一次（共享选择器块），避免两处纹理几何各调各的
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
    // 阅读页不得自己写一套缩进 / 偏好（缩进是写作面编辑语义）
    expect(page).not.toContain("data-writing-indent");
  });
});
