import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { theme } from "antd";
import { COMPONENT_TOKENS_DARK, COMPONENT_TOKENS_LIGHT, DARK_TOKEN, LIGHT_TOKEN } from "./AntdProvider";

function parseColor(value: string): [number, number, number, number] {
  const hex = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1]!;
    const full = h.length === 3 ? h.replace(/./g, (c) => c + c) : h;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    return [r!, g!, b!, 1];
  }
  const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
  if (parts.length < 3) throw new Error(`无法解析颜色：${value}`);
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
}

function over(color: string, base: [number, number, number]): [number, number, number] {
  const [r, g, b, a] = parseColor(color);
  return [0, 1, 2].map((i) => Math.round([r, g, b][i]! * a + base[i]! * (1 - a))) as [
    number,
    number,
    number,
  ];
}

function luminance([r, g, b]: [number, number, number]): number {
  const channel = (raw: number) => {
    const c = raw / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(fg: string, bg: string, base: [number, number, number]): number {
  const surface = over(bg, base);
  const text = over(fg, surface);
  const a = luminance(text);
  const b = luminance(surface);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

describe("派生 alias 覆盖（选中面 / Alert info 面）", () => {
  const cases = [
    { name: "浅色", config: { algorithm: theme.defaultAlgorithm, token: LIGHT_TOKEN } },
    { name: "深色", config: { algorithm: theme.darkAlgorithm, token: DARK_TOKEN } },
  ] as const;

  for (const { name, config } of cases) {
    it(`${name}：colorInfo = 主色（antd Progress 的 line 描边取 colorInfo 而非 colorPrimary）`, () => {
      const token = theme.getDesignToken(config);
      expect(token.colorInfo, `${name} colorInfo`).toBe(token.colorPrimary);
    });

    it(`${name}：Alert info 面（colorInfoBg）与 colorText 对比度 ≥ 4.5:1（WCAG AA）`, () => {
      const token = theme.getDesignToken(config);
      const base = over(token.colorBgContainer, [255, 255, 255]);
      const ratio = contrast(token.colorText, token.colorInfoBg, base);
      expect(ratio, `${name} colorInfoBg=${token.colorInfoBg} 压 colorText=${token.colorText}`).toBeGreaterThanOrEqual(4.5);
    });

    it(`${name}：选中/选中+hover 面与字色对比度 ≥ 4.5:1（WCAG AA）`, () => {
      const token = theme.getDesignToken(config);
      const base = over(token.colorBgContainer, [255, 255, 255]);
      const faces: Record<string, string> = {
        controlItemBgActive: token.controlItemBgActive,
        controlItemBgActiveHover: token.controlItemBgActiveHover,
        controlItemBgHover: token.controlItemBgHover,
      };
      for (const [key, surface] of Object.entries(faces)) {
        const ratio = contrast(token.colorText, surface, base);
        expect(ratio, `${name} ${key}=${surface} 压 colorText=${token.colorText}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(token.fontWeightStrong).toBeGreaterThanOrEqual(600);
    });

    it(`${name}：选中面不等于派生 colorPrimaryBg（深墨主色的中灰陷阱）`, () => {
      const token = theme.getDesignToken(config);
      expect(token.controlItemBgActive).not.toBe(token.colorPrimaryBg);
      expect(token.controlItemBgActiveHover).not.toBe(token.colorPrimaryBgHover);
    });
  }

  it("自检：裸深墨 seed（不加选中面覆盖）派生值确实不可读——守卫能捕获该坑", () => {
    const raw = theme.getDesignToken({
      algorithm: theme.defaultAlgorithm,
      token: { colorPrimary: "#37352f", colorText: "#37352f" },
    });
    const white: [number, number, number] = [255, 255, 255];
    expect(contrast(raw.colorText, raw.controlItemBgActive, white)).toBeLessThan(4.5);
    expect(contrast(raw.colorText, raw.controlItemBgActiveHover, white)).toBeLessThan(4.5);
  });
});

describe("Tabs 组件 token（中栏页头分割线契约）", () => {
  it("浅/深两态 horizontalMargin 归零（否则 tab 底线与内容之间空 16px）", () => {
    expect(COMPONENT_TOKENS_LIGHT.Tabs?.horizontalMargin).toBe("0");
    expect(COMPONENT_TOKENS_DARK.Tabs?.horizontalMargin).toBe("0");
  });

  it("未选中 tab 字色 = 该模式次级文字档（选中/指示条由 antd 默认 colorPrimary 承担，不重复覆盖）", () => {
    expect(COMPONENT_TOKENS_LIGHT.Tabs?.itemColor).toBe(LIGHT_TOKEN.colorTextSecondary);
    expect(COMPONENT_TOKENS_DARK.Tabs?.itemColor).toBe(DARK_TOKEN.colorTextSecondary);
  });
});

describe("行高/缩进列几何（大纲页缩进列对齐依赖的 antd 值）", () => {
  const SMALL_ICON_ONLY_WIDTH_PX = 24;

  it("浅/深两态 controlHeightSM 均为 24px（= 大纲行占位 `w-6` 与折叠箭头同宽的前提）", () => {
    for (const [name, config] of [
      ["light", { algorithm: theme.defaultAlgorithm, token: LIGHT_TOKEN }],
      ["dark", { algorithm: theme.darkAlgorithm, token: DARK_TOKEN }],
    ] as const) {
      const token = theme.getDesignToken(config);
      expect(token.controlHeightSM, `${name} controlHeightSM`).toBe(SMALL_ICON_ONLY_WIDTH_PX);
      expect(token.controlHeight * 0.75, `${name} controlHeight×0.75`).toBe(SMALL_ICON_ONLY_WIDTH_PX);
    }
  });
});

describe("错误文案色（field-error / save-error）的对比度", () => {
  const CSS = readFileSync(new URL("../index.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const hexes = [...CSS.matchAll(/--error-text:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1]!);

  function solidContrast(fg: string, bg: string): number {
    const [fr, fgG, fb] = parseColor(fg);
    const [br, bgG, bb] = parseColor(bg);
    const a = luminance([fr!, fgG!, fb!]);
    const b = luminance([br!, bgG!, bb!]);
    const [hi, lo] = a > b ? [a, b] : [b, a];
    return (hi + 0.05) / (lo + 0.05);
  }

  it("index.css 里正好一对（浅色在前、深色在后），且两态不同值", () => {
    expect(hexes, `index.css 的 --error-text：${hexes.join(" / ")}`).toHaveLength(2);
    expect(hexes[0]).not.toBe(hexes[1]);
  });

  it("浅色态：白底（卡片）与灰底（页面）都 ≥ 4.5:1", () => {
    const light = hexes[0]!;
    for (const bg of ["#ffffff", "#f6f5f4"]) {
      expect(solidContrast(light, bg), `${light} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("深色态：容器 / 布局 / 首帧兜底底都 ≥ 4.5:1", () => {
    const dark = hexes[1]!;
    for (const bg of ["#202020", "#191919", "#141414"]) {
      expect(solidContrast(dark, bg), `${dark} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("警告文案色（作品体检 warning 行）的对比度", () => {
  const CSS = readFileSync(new URL("../index.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const hexes = [...CSS.matchAll(/--warning-text:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1]!);

  function solidContrast(fg: string, bg: string): number {
    const [fr, fgG, fb] = parseColor(fg);
    const [br, bgG, bb] = parseColor(bg);
    const a = luminance([fr!, fgG!, fb!]);
    const b = luminance([br!, bgG!, bb!]);
    const [hi, lo] = a > b ? [a, b] : [b, a];
    return (hi + 0.05) / (lo + 0.05);
  }

  it("index.css 里正好一对（浅色在前、深色在后），且两态不同值", () => {
    expect(hexes, `index.css 的 --warning-text：${hexes.join(" / ")}`).toHaveLength(2);
    expect(hexes[0]).not.toBe(hexes[1]);
  });

  it("浅色态：白底（卡片）与页面灰底都 ≥ 4.5:1", () => {
    const light = hexes[0]!;
    for (const bg of ["#ffffff", "#f6f5f4"]) {
      expect(solidContrast(light, bg), `${light} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("深色态：容器 / 布局 / 首帧兜底底都 ≥ 4.5:1", () => {
    const dark = hexes[1]!;
    for (const bg of ["#202020", "#191919", "#141414"]) {
      expect(solidContrast(dark, bg), `${dark} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
