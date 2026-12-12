import { useState, type CSSProperties } from "react";

export const WRITING_PREFS_STORAGE_KEY = "ai-editor:writing";

export type WritingFont = "sans" | "song" | "kai" | "fang" | "mono";
export type WritingFontSize = 14 | 16 | 18 | 20;
export type WritingLineHeight = 1.5 | 1.8 | 2;
export type WritingPaper = "default" | "cream" | "warm";
export type WritingPaperTexture = "none" | "ruled" | "grid";

export interface WritingPrefs {
  font: WritingFont;
  fontSize: WritingFontSize;
  lineHeight: WritingLineHeight;
  paper: WritingPaper;
  paperTexture: WritingPaperTexture;
  indent: boolean;
}

export interface WritingFontOption {
  value: WritingFont;
  label: string;
  css: string;
}

export const WRITING_FONT_OPTIONS: WritingFontOption[] = [
  { value: "sans", label: "无衬线", css: "var(--font-sans)" },
  { value: "song", label: "宋体", css: '"Songti SC", SimSun, serif' },
  { value: "kai", label: "楷体", css: '"Kaiti SC", KaiTi, serif' },
  { value: "fang", label: "仿宋", css: "FangSong, serif" },
  { value: "mono", label: "等宽", css: "ui-monospace, Consolas, monospace" },
];

export const WRITING_FONT_SIZE_OPTIONS: { value: WritingFontSize; label: string }[] = [
  { value: 14, label: "14" },
  { value: 16, label: "16" },
  { value: 18, label: "18" },
  { value: 20, label: "20" },
];

export const WRITING_LINE_HEIGHT_OPTIONS: { value: WritingLineHeight; label: string }[] = [
  { value: 1.5, label: "1.5" },
  { value: 1.8, label: "1.8" },
  { value: 2, label: "2.0" },
];

export interface WritingPaperOption {
  value: WritingPaper;
  label: string;
  css: string | null;
}

export const WRITING_PAPER_OPTIONS: WritingPaperOption[] = [
  { value: "default", label: "默认", css: null },
  { value: "cream", label: "米黄", css: "var(--paper-cream)" },
  { value: "warm", label: "暖灰", css: "var(--paper-warm)" },
];

export const WRITING_PAPER_TEXTURE_OPTIONS: { value: WritingPaperTexture; label: string }[] = [
  { value: "none", label: "无" },
  { value: "ruled", label: "横线" },
  { value: "grid", label: "网格" },
];

export const WRITING_INDENT_OPTIONS: { value: boolean; label: string }[] = [
  { value: false, label: "关" },
  { value: true, label: "开" },
];

export const DEFAULT_WRITING_PREFS: WritingPrefs = {
  font: "sans",
  fontSize: 16,
  lineHeight: 1.5,
  paper: "default",
  paperTexture: "none",
  indent: false,
};

function isOptionValue<T>(options: readonly { value: T }[], candidate: unknown): candidate is T {
  return options.some((option) => option.value === candidate);
}

export function parseWritingPrefs(raw: string | null): WritingPrefs {
  if (!raw) return DEFAULT_WRITING_PREFS;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_WRITING_PREFS;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return DEFAULT_WRITING_PREFS;
  const rec = data as Record<string, unknown>;
  return {
    font: isOptionValue(WRITING_FONT_OPTIONS, rec.font) ? rec.font : DEFAULT_WRITING_PREFS.font,
    fontSize: isOptionValue(WRITING_FONT_SIZE_OPTIONS, rec.fontSize)
      ? rec.fontSize
      : DEFAULT_WRITING_PREFS.fontSize,
    lineHeight: isOptionValue(WRITING_LINE_HEIGHT_OPTIONS, rec.lineHeight)
      ? rec.lineHeight
      : DEFAULT_WRITING_PREFS.lineHeight,
    paper: isOptionValue(WRITING_PAPER_OPTIONS, rec.paper) ? rec.paper : DEFAULT_WRITING_PREFS.paper,
    paperTexture: isOptionValue(WRITING_PAPER_TEXTURE_OPTIONS, rec.paperTexture)
      ? rec.paperTexture
      : DEFAULT_WRITING_PREFS.paperTexture,
    indent: isOptionValue(WRITING_INDENT_OPTIONS, rec.indent) ? rec.indent : DEFAULT_WRITING_PREFS.indent,
  };
}

export function serializeWritingPrefs(prefs: WritingPrefs): string {
  return JSON.stringify({
    font: prefs.font,
    fontSize: prefs.fontSize,
    lineHeight: prefs.lineHeight,
    paper: prefs.paper,
    paperTexture: prefs.paperTexture,
    indent: prefs.indent,
  });
}

export function writingFontCss(font: WritingFont): string {
  const option = WRITING_FONT_OPTIONS.find((entry) => entry.value === font) ?? WRITING_FONT_OPTIONS[0];
  return option.css;
}

export function writingPaperCss(paper: WritingPaper): string | null {
  const option = WRITING_PAPER_OPTIONS.find((entry) => entry.value === paper) ?? WRITING_PAPER_OPTIONS[0];
  return option.css;
}

interface WritingTypeCssVars extends CSSProperties {
  "--writing-font": string;
  "--writing-font-size": string;
  "--writing-line-height": string;
}

interface WritingCssVars extends WritingTypeCssVars {
  "--paper-bg"?: string;
}

export function toWritingTypeCssVars(prefs: WritingPrefs): WritingTypeCssVars {
  return {
    "--writing-font": writingFontCss(prefs.font),
    "--writing-font-size": `${prefs.fontSize}px`,
    "--writing-line-height": String(prefs.lineHeight),
  };
}

export function toWritingCssVars(prefs: WritingPrefs): WritingCssVars {
  const paperBg = writingPaperCss(prefs.paper);
  return {
    ...toWritingTypeCssVars(prefs),
    ...(paperBg === null ? {} : { "--paper-bg": paperBg }),
  };
}

function readStorage(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(WRITING_PREFS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStorage(json: string): void {
  try {
    window.localStorage.setItem(WRITING_PREFS_STORAGE_KEY, json);
  } catch {
  }
}

export function useWritingPrefs() {
  const [prefs, setPrefs] = useState<WritingPrefs>(() => parseWritingPrefs(readStorage()));

  function setPref<K extends keyof WritingPrefs>(key: K, value: WritingPrefs[K]) {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value } as WritingPrefs;
      writeStorage(serializeWritingPrefs(next));
      return next;
    });
  }

  return { prefs, setPref };
}
