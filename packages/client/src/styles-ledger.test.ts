// 样式账本：两类「已确认无消费者的样式声明」不得复活。
// 为什么是源码扫描（同 `components/character/character-leave-guard.test.ts`）：这类死码的失效形态是
// 「声明还在、观感毫无变化、类型与其它测试全绿」——只有把「有没有消费者」写成断言才拦得住。
//
// 两类死码（2026-11 清账，口径实测自 `@blocknote@0.54.2` 与 `canvas-theme.css`）：
// - `blocknote.css` 的 4 个 `--bn-colors-*` 映射：库内只声明不读取（`var()` 命中 0）；
// - 画布 `LOD_CLASS.full` 产出的 `lod-full` 类：`canvas-theme.css` 里没有任何规则（全是 `.lod-far`）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DIR = fileURLToPath(new URL(".", import.meta.url));

const BLOCKNOTE_CSS = "components/blocknote/blocknote.css";
const CANVAS_THEME_CSS = "components/outline-canvas/canvas-theme.css";
const OUTLINE_CANVAS = "pages/OutlineCanvas.tsx";
const DESIGN = "../../../docs/ui/DESIGN.md";

/** 库内 `var()` 命中 0 的名字：映射了也是空转，删掉不影响观感 */
const DEAD_BN_COLORS = [
  "--bn-colors-tooltip-text",
  "--bn-colors-tooltip-background",
  "--bn-colors-hovered-text",
  "--bn-colors-selected-background",
] as const;
/** 库内确有读取（`@blocknote/ariakit`）⇒ 必须留着：删了等于该状态回落到库默认色 */
const LIVE_BN_COLORS = ["--bn-colors-selected-text", "--bn-colors-hovered-background"] as const;
/** full 档不产出类名：这个字面量一旦回到源码或 CSS 选择器，就是又一次「声明了没人用」 */
const DEAD_LOD_CLASS = "lod-full";

function read(relative: string): string {
  return readFileSync(DIR + relative, "utf8");
}

function count(source: string, needle: string): number {
  return source.split(needle).length - 1;
}

/**
 * 剥掉 CSS 注释：**引号感知**。朴素的正则（`/\/\*` 到最近的结束标记、惰性匹配）会从
 * `content: "/*"` 这类字符串里的起始符一路吃到下一个结束标记，把中间的真规则一起吞掉 ⇒ 回归（死变量被加回来）会静默变绿。
 * 注释字符换成空格、保留换行（行号不错位）。
 */
function stripCssComments(source: string): string {
  let out = "";
  let index = 0;
  let quote: string | null = null;
  while (index < source.length) {
    const ch = source[index];
    if (quote !== null) {
      out += ch;
      if (ch === "\\") {
        out += source[index + 1] ?? "";
        index += 2;
        continue;
      }
      if (ch === quote) quote = null;
      index += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      index += 1;
      continue;
    }
    if (ch === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(index, stop).replace(/[^\n]/g, " ");
      index = stop;
      continue;
    }
    out += ch;
    index += 1;
  }
  return out;
}

describe("样式账本（死映射 / 空类名）", () => {
  it("blocknote.css 不再映射库内 var() 命中 0 的 4 个 --bn-colors-*", () => {
    // 注释面不进消费面：文件头与删除处的注释本来就要点名这些变量（否则「为什么删」无处可查）——
    // 口径同 design-discipline.test.ts 的 isCommentLine / deadCssVars。
    const css = stripCssComments(read(BLOCKNOTE_CSS));
    for (const name of DEAD_BN_COLORS) {
      expect(count(css, name), `${name} 应已删除`).toBe(0);
    }
  });

  it("blocknote.css 仍映射库内确有读取的 selected-text / hovered-background", () => {
    const css = stripCssComments(read(BLOCKNOTE_CSS));
    for (const name of LIVE_BN_COLORS) {
      expect(count(css, `${name}:`), `${name} 不得误删`).toBeGreaterThan(0);
    }
  });

  it("canvas-theme.css 里没有 .lod-full 选择器规则（注释里提及不算）", () => {
    const css = stripCssComments(read(CANVAS_THEME_CSS));
    expect(count(css, `.${DEAD_LOD_CLASS}`)).toBe(0);
    // 反向：far 档规则仍在（否则这条断言是在空转：整套 LOD 被删也能绿）
    expect(count(css, ".lod-far")).toBeGreaterThan(0);
  });

  it("OutlineCanvas.tsx 的 LOD_CLASS 不再产出 lod-full", () => {
    const source = read(OUTLINE_CANVAS);
    expect(count(source, `"${DEAD_LOD_CLASS}"`)).toBe(0);
    // full 档必须是空串（`cn()` 忽略空串 ⇒ 容器在 full 档不挂任何 lod-* 类）
    expect(source).toContain('full: ""');
  });

  it("注释剥离是引号感知的：字符串里的起始符不会吞掉后面的真规则", () => {
    // 反例来自独立复核：朴素正则从 `content:"/*"` 里的起始符一路吃到下一个结束标记，
    // 把中间的声明一起吞掉 ⇒「死变量被加回来」这种回归会静默变绿。
    const synthetic = '.a{content:"/*"} .b{--bn-colors-tooltip-text:var(--x)} /* 注释 */';
    expect(stripCssComments(synthetic)).toContain("--bn-colors-tooltip-text");
  });

  it("DESIGN.md 的 --bn-* 映射表与 blocknote.css 一致（4 个死名字同样 0 命中）", () => {
    const design = read(DESIGN);
    for (const name of DEAD_BN_COLORS) {
      expect(count(design, name), `${name} 不应再登记`).toBe(0);
    }
    for (const name of LIVE_BN_COLORS) {
      expect(count(design, name), `${name} 仍须登记`).toBe(1);
    }
  });
});
