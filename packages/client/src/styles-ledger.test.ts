import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DIR = fileURLToPath(new URL(".", import.meta.url));

const BLOCKNOTE_CSS = "components/blocknote/blocknote.css";
const CANVAS_THEME_CSS = "components/outline-canvas/canvas-theme.css";
const OUTLINE_CANVAS = "pages/OutlineCanvas.tsx";
const DESIGN = "../../../docs/ui/DESIGN.md";

const DEAD_BN_COLORS = [
  "--bn-colors-tooltip-text",
  "--bn-colors-tooltip-background",
  "--bn-colors-hovered-text",
  "--bn-colors-selected-background",
] as const;
const LIVE_BN_COLORS = ["--bn-colors-selected-text", "--bn-colors-hovered-background"] as const;
const DEAD_LOD_CLASS = "lod-full";

function read(relative: string): string {
  return readFileSync(DIR + relative, "utf8");
}

function count(source: string, needle: string): number {
  return source.split(needle).length - 1;
}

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
    expect(count(css, ".lod-far")).toBeGreaterThan(0);
  });

  it("OutlineCanvas.tsx 的 LOD_CLASS 不再产出 lod-full", () => {
    const source = read(OUTLINE_CANVAS);
    expect(count(source, `"${DEAD_LOD_CLASS}"`)).toBe(0);
    expect(source).toContain('full: ""');
  });

  it("注释剥离是引号感知的：字符串里的起始符不会吞掉后面的真规则", () => {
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
