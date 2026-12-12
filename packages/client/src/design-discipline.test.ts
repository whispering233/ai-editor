import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL(".", import.meta.url));

interface Rule {
  id: string;
  violationsIn: (line: string) => boolean;
  allow?: (file: string) => boolean;
}

const COLOR_ALLOW = ["components/AntdProvider.tsx"];

function importantClasses(line: string): string[] {
  return [...line.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)]
    .flatMap((m) => (m[1] ?? m[2] ?? "").split(/\s+/))
    .filter((token) => token.startsWith("!"));
}

const ANTD_OVERRIDDEN_PROPS =
  /(?:^|\s)(?:w-\d|h-\d|px-|py-|ps-|pe-|pt-|pb-|pl-|pr-|justify-|cursor-|rounded-(?:sm|md|lg|xl|2xl|full)|text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|\[\d))/;

const ANTD_ROOT_EXTRA_PROPS: Record<string, RegExp> = {
  InputNumber: /(?:^|\s)w-full(?:\s|$)/,
};

const ANTD_GUARDED_COMPONENTS = ["Button", "Input", "InputNumber"];

function openingTagAt(source: string, start: number): string | null {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    else if (ch === ">" && depth === 0) return source.slice(start, i + 1);
  }
  return null;
}

function stripExpressions(tag: string): string {
  let previous = tag;
  for (let i = 0; i < 10; i += 1) {
    const next = previous.replace(/\{[^{}]*\}/g, "");
    if (next === previous) break;
    previous = next;
  }
  return previous;
}

function antdRootOverrides(source: string): boolean {
  for (const component of ANTD_GUARDED_COMPONENTS) {
    const tag = new RegExp(`<${component}\\b`, "g");
    let match = tag.exec(source);
    while (match !== null) {
      const opening = openingTagAt(source, match.index);
      const className = stripExpressions(opening ?? "").match(/className="([^"]*)"/)?.[1];
      if (className === undefined) {
        match = tag.exec(source);
        continue;
      }
      const extra = ANTD_ROOT_EXTRA_PROPS[component];
      if (ANTD_OVERRIDDEN_PROPS.test(className) || (extra !== undefined && extra.test(className))) {
        return true;
      }
      match = tag.exec(source);
    }
  }
  return false;
}

function buttonVariantWithoutColor(source: string): boolean {
  const tag = /<Button\b/g;
  let match = tag.exec(source);
  while (match !== null) {
    const opening = openingTagAt(source, match.index) ?? "";
    if (/\svariant=/.test(opening) && !/\scolor=/.test(opening)) return true;
    match = tag.exec(source);
  }
  return false;
}

function dangerIgnoredByColorVariant(source: string): boolean {
  const tag = /<Button\b/g;
  let match = tag.exec(source);
  while (match !== null) {
    const opening = openingTagAt(source, match.index) ?? "";
    if (/\scolor=/.test(opening) && /\svariant=/.test(opening) && /\sdanger(?:[=\s/>])/.test(opening)) {
      return true;
    }
    match = tag.exec(source);
  }
  return false;
}

const RULES: Rule[] = [
  {
    id: "lucide-import",
    violationsIn: (line) => /from\s+["']lucide-react["']/.test(line),
  },
  {
    id: "hardcoded-color",
    violationsIn: (line) => /(?<!&)#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/.test(line),
    allow: (file) => COLOR_ALLOW.includes(file),
  },
  {
    id: "important-class",
    violationsIn: (line) => importantClasses(line).length > 0,
  },
  {
    id: "ad-hoc-font-size",
    violationsIn: (line) => /text-\[\d+(?:\.\d+)?(?:px|rem)\]/.test(line),
  },
  {
    id: "primary-bg-token",
    violationsIn: (line) => /colorPrimaryBg\b/.test(line),
  },
  {
    id: "dropdown-menu-selectable",
    violationsIn: (line) => /\bselectable\b/.test(line),
  },
  {
    id: "ref-chip-shell",
    violationsIn: (line) => /rounded-(?:sm|md) border border-border px-1\.5 py-0\.5/.test(line),
    allow: (file) => file === "components/ui/ref-chip.tsx",
  },
  {
    id: "skeleton-block-shell",
    violationsIn: (line) => /space-y-3 rounded-(?:md|lg) border border-border p-4/.test(line),
    allow: (file) => file === "components/ui/skeleton-block.tsx" || file === "components/character/character-detail.tsx",
  },
  {
    id: "raw-error-card",
    violationsIn: (line) => /rounded-md border border-border p-4 text-sm text-muted-foreground/.test(line),
  },
];

function dynamicClassConcat(source: string): boolean {
  for (const m of source.matchAll(/className=\{`([^`]*)`\}/g)) {
    if (/-\$\{/.test(m[1] ?? "")) return true;
  }
  return false;
}

function sourceFiles(dir: string = SRC): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry) || /\.test\.(ts|tsx)$/.test(entry)) continue;
    out.push({ path: relative(SRC, full).split(sep).join("/"), text: readFileSync(full, "utf8") });
  }
  return out;
}

const FILES = sourceFiles();

const LEGACY_LINK_SITES = ["text-primary hover:underline", "hover:text-primary"];

const ALERT_ERROR_ALLOW = ["components/chat/ChatPanel.tsx"];

const SHELL_CLASS = "border-destructive/30 bg-destructive/10";
const ERROR_BANNER_ALLOW = [
  "components/ui/error-banner.tsx",
  "components/feedback/ErrorBoundary.tsx",
  "components/feedback/FeedbackHost.tsx",
  "components/delta/compute-preview.tsx",
];

const ERROR_TEXT_ALLOW = [
  "components/ui/error-banner.tsx",
  "components/feedback/FeedbackHost.tsx",
  "components/delta/compute-preview.tsx",
  "components/ui/context-menu.tsx",
  "components/feedback/ErrorBoundary.tsx",
];

const ERROR_TEXT_LINE_ALLOW: RegExp[] = [/proposal\.status === "stale"/, /isSkipped\s*\?/];

const STATIC_DESTRUCTIVE_BG = /(?:^|[\s"'`])bg-destructive(?:\/\d+)?(?=[\s"'`]|$)/;

function bareErrorTextHits(line: string): number {
  const withoutErrorSurfaces = line.replace(/"[^"]*"|`[^`]*`/g, (whole) =>
    STATIC_DESTRUCTIVE_BG.test(whole) ? '""' : whole,
  );
  return [...withoutErrorSurfaces.matchAll(/text-destructive\b/g)].length;
}

function isBareErrorTextLine(line: string): boolean {
  if (bareErrorTextHits(line) === 0) return false;
  return !ERROR_TEXT_LINE_ALLOW.some((pattern) => pattern.test(line));
}

function bareErrorTextSites(): string[] {
  const out: string[] = [];
  for (const file of FILES) {
    if (!file.path.endsWith(".tsx") || ERROR_TEXT_ALLOW.includes(file.path)) continue;
    file.text.split("\n").forEach((text, index) => {
      if (isCommentLine(text) || !isBareErrorTextLine(text)) return;
      out.push(`${file.path}:${index + 1}  ${text.trim().slice(0, 120)}`);
    });
  }
  return out;
}

const UNSAVED_GUARD_ALLOW = [
  "hooks/use-unsaved-guard.ts",
  "hooks/use-leave-guard.ts",
  "hooks/use-back-guard.ts",
];

function legacyGuardHits(text: string): string[] {
  return [...text.matchAll(/\buse(?:LeaveGuard|BackGuard)\s*\(/g)].map((m) => m[0]);
}

function legacyGuardCallSites(): string[] {
  const out: string[] = [];
  for (const file of FILES) {
    if (UNSAVED_GUARD_ALLOW.includes(file.path)) continue;
    for (const match of file.text.matchAll(/\buse(?:LeaveGuard|BackGuard)\s*\(/g)) {
      const line = file.text.slice(0, match.index).split("\n").length;
      out.push(`${file.path}:${line}`);
    }
  }
  return out;
}

function dialogMaxWidthClasses(): string[] {
  const out: string[] = [];
  for (const file of FILES) {
    let index = file.text.indexOf("<DialogContent");
    while (index !== -1) {
      const tag = openingTagAt(file.text, index);
      if (tag !== null && /\b(?:sm:|md:|lg:|xl:)?max-w-/.test(tag)) {
        const line = file.text.slice(0, index).split("\n").length;
        out.push(`${file.path}:${line}  ${tag.replace(/\s+/g, " ").slice(0, 100)}`);
      }
      index = file.text.indexOf("<DialogContent", index + 1);
    }
  }
  return out;
}

function cssFiles(dir: string = SRC): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...cssFiles(full));
      continue;
    }
    if (!/\.css$/.test(entry)) continue;
    out.push({ path: relative(SRC, full).split(sep).join("/"), text: readFileSync(full, "utf8") });
  }
  return out;
}

const UTILITY_PREFIX_BY_NAMESPACE: Record<string, string[]> = {
  color: [
    "bg",
    "text",
    "border(?:-[tblrxy])?",
    "ring",
    "fill",
    "stroke",
    "from",
    "to",
    "via",
    "divide",
    "outline",
    "accent",
    "caret",
    "decoration",
    "shadow",
    "drop-shadow",
  ],
  radius: ["rounded(?:-[tblrse]{1,2})?"],
  font: ["font"],
};

interface CssVarDecl {
  name: string;
  value: string;
  path: string;
  line: number;
}

function cssVarDecls(files: { path: string; text: string }[]): CssVarDecl[] {
  const out: CssVarDecl[] = [];
  for (const file of files) {
    file.text.split("\n").forEach((text, index) => {
      const m = /^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/.exec(text);
      if (m) out.push({ name: m[1], value: m[2], path: file.path, line: index + 1 });
    });
  }
  return out;
}

function stripVarDeclarations(text: string): string {
  return text.replace(/^\s*--[a-z0-9-]+\s*:[^;]*;.*$/gm, "");
}

function findDeadVars(decls: CssVarDecl[], haystack: string): string[] {
  const facade = new Map<string, string>();
  for (const decl of decls) {
    const asColor = /^--color-([a-z0-9-]+)$/.exec(decl.name);
    const asVar = /^var\((--[a-z0-9-]+)\)$/.exec(decl.value.trim());
    if (asColor && asVar) facade.set(asVar[1], asColor[1]);
  }
  const escapes = (s: string) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
  const usesUtility = (key: string, prefixes: string[]) =>
    new RegExp(`(?<![\\w-])(?:${prefixes.join("|")})-${escapes(key)}(?![\\w-])`).test(haystack);

  const dead: string[] = [];
  const seen = new Set<string>();
  for (const decl of decls) {
    if (seen.has(decl.name)) continue;
    seen.add(decl.name);
    if (haystack.includes(`var(${decl.name})`)) continue;
    const [, namespace, rest] = /^--(color|radius|font)-([a-z0-9-]+)$/.exec(decl.name) ?? [];
    const facadeKey = facade.get(decl.name);
    const consumed =
      (rest !== undefined && usesUtility(rest, UTILITY_PREFIX_BY_NAMESPACE[namespace])) ||
      (facadeKey !== undefined && usesUtility(facadeKey, UTILITY_PREFIX_BY_NAMESPACE.color));
    if (!consumed) dead.push(`${decl.path}:${decl.line}  ${decl.name}`);
  }
  return dead;
}

function deadCssVars(): string[] {
  const css = cssFiles();
  const index = css.find((file) => file.path === "index.css");
  if (!index) return [];
  const codeOnly = (text: string) => text.split("\n").filter((line) => !isCommentLine(line));
  const haystack = [
    ...FILES.flatMap((file) => codeOnly(file.text)),
    ...css.flatMap((file) => codeOnly(stripVarDeclarations(file.text))),
  ].join("\n");
  return findDeadVars(cssVarDecls([index]), haystack);
}

function isCommentLine(text: string): boolean {
  return /^\s*(\/\/|\/\*|\*)/.test(text);
}

describe("视觉纪律守卫（源码扫描）", () => {
  for (const rule of RULES) {
    it(`${rule.id}：全仓无违规`, () => {
      const hits = FILES.filter((file) => !rule.allow?.(file.path)).flatMap((file) =>
        file.text
          .split("\n")
          .map((line, index) => ({ file: file.path, line: index + 1, text: line }))
          .filter((entry) => !isCommentLine(entry.text) && rule.violationsIn(entry.text))
          .map((entry) => `${entry.file}:${entry.line}  ${entry.text.trim().slice(0, 120)}`),
      );
      expect(hits).toEqual([]);
    });
  }

  it("antd-root-override：antd 组件根元素无被无层 CSS 压掉的类", () => {
    const hits = FILES.filter((file) => antdRootOverrides(file.text)).map((file) => file.path);
    expect(hits).toEqual([]);
  });

  it("cssvar-scope：index.html 的 <html class> 与 AntdProvider 的 CSS_VAR_KEY 同值", () => {
    const provider = FILES.find((f) => f.path === "components/AntdProvider.tsx");
    const key = provider?.text.match(/export const CSS_VAR_KEY = "([^"]+)";/)?.[1];
    expect(key, "AntdProvider 必须导出 CSS_VAR_KEY 常量").toBeTruthy();
    expect(provider?.text).toContain("cssVar: { key: CSS_VAR_KEY }");
    const html = readFileSync(join(SRC, "..", "index.html"), "utf8");
    expect(html).toMatch(new RegExp(`<html[^>]*class="[^"]*\\b${key}\\b`));
  });

  it("no-dynamic-class：Tailwind 类名不得拼接（拼接类不会被生成）", () => {
    const hits = FILES.filter((file) => dynamicClassConcat(file.text)).map((f) => f.path);
    expect(hits).toEqual([]);
  });

  it("button-variant-color：Button 的 variant 必须与 color 同时给", () => {
    const hits = FILES.filter((file) => buttonVariantWithoutColor(file.text)).map((f) => f.path);
    expect(hits).toEqual([]);
  });

  it("danger-color-variant：color+variant 同时给出时不得再用 danger 糖（会被静默忽略）", () => {
    const hits = FILES.filter((file) => dangerIgnoredByColorVariant(file.text)).map((f) => f.path);
    expect(hits).toEqual([]);
  });

  it("dead-token：index.css 的变量都有 index.css 声明之外的可达消费", () => {
    expect(deadCssVars()).toEqual([]);
  });

  it("error-banner-shell：错误条壳串只允许出现在唯一实现与三处豁免里", () => {
    const hits = FILES.filter(
      (file) => !ERROR_BANNER_ALLOW.includes(file.path) && file.text.includes(SHELL_CLASS),
    ).map((file) => file.path);
    expect(hits).toEqual([]);
  });

  it("dialog-width-prop：DialogContent 不得用 Tailwind 宽度类（会被 antd 无层 CSS 压掉）", () => {
    expect(dialogMaxWidthClasses()).toEqual([]);
  });

  it("error-text-shell：`text-destructive` 只留在红淡底块与白名单文件里", () => {
    expect(bareErrorTextSites()).toEqual([]);
  });

  it("link-shell：正文链接不得回退成墨色（链接是蓝的、按钮是墨的）", () => {
    const hits = FILES.flatMap((file) =>
      LEGACY_LINK_SITES.filter((site) => file.text.includes(site)).map(
        (site) => `${file.path} · ${site}`,
      ),
    );
    expect(hits).toEqual([]);
  });

  it("alert-error-shell：`Alert type=\"error\"` 只允许 ChatPanel 的流式错误条", () => {
    const hits = FILES.filter(
      (file) => !ALERT_ERROR_ALLOW.includes(file.path) && /type=\"error\"/.test(file.text),
    ).map((file) => file.path);
    expect(hits).toEqual([]);
  });

  it("unsaved-guard-shell：离开闸门只有一个入口（调用点不得直接用旧两 hook）", () => {
    expect(legacyGuardCallSites()).toEqual([]);
  });
});

describe("守卫规则自检（规则必须能识别违规样例，否则规则形同虚设）", () => {
  it("error-text-shell 命中裸底文案、放过红底块与状态轴白名单", () => {
    expect(bareErrorTextHits(`<p className="text-sm text-destructive">{saveError}</p>`)).toBe(1);
    expect(bareErrorTextHits(`<p className="text-sm text-destructive bg-destructive/10" />`)).toBe(0);
    expect(
      bareErrorTextHits(`<div className="bg-destructive/10"><span className="text-destructive" /></div>`),
    ).toBe(1);
    expect(ERROR_TEXT_ALLOW.includes("components/delta/compute-preview.tsx")).toBe(true);
    expect(ERROR_TEXT_ALLOW.includes("pages/Dashboard.tsx")).toBe(false);
    expect(bareErrorTextHits(`<p className="text-sm text-destructive hover:bg-destructive/10" />`)).toBe(1);
    expect(isBareErrorTextLine('proposal.status === "stale" && "text-destructive",')).toBe(false);
    expect(isBareErrorTextLine('isSkipped ? "text-destructive" : "text-muted-foreground",')).toBe(false);
    expect(isBareErrorTextLine('<p className="text-xs text-destructive">保存失败，请重试</p>')).toBe(true);
    expect(bareErrorTextSites().filter((site) => site.startsWith("components/ui/field-error.tsx"))).toEqual(
      [],
    );
  });

  it("unsaved-guard-shell 命中旧两 hook、放过闸门入口", () => {
    expect(legacyGuardHits("useBackGuard(dirty, confirm)")).toEqual(["useBackGuard("]);
    expect(legacyGuardHits("useLeaveGuard(dirty, confirm)")).toEqual(["useLeaveGuard("]);
    expect(legacyGuardHits("useUnsavedGuard(dirty, confirm)")).toEqual([]);
    expect(legacyGuardHits("import { useBackGuard } from \"./x\";")).toEqual([]);
  });
  it("逐条命中违规样例", () => {
    const samples: Record<string, string> = {
      "lucide-import": `import { Trash2 } from "lucide-react";`,
      "hardcoded-color": `className="text-[#1677ff]"`,
      "important-class": `className="!mb-0 text-sm"`,
      "ad-hoc-font-size": `className="text-[13px]"`,
      "primary-bg-token": `styles={{ content: { background: token.colorPrimaryBg } }}`,
      "dropdown-menu-selectable": `menu={{ items, selectable: true, selectedKeys: [id] }}`,
      "ref-chip-shell": `<button className="rounded-md border border-border px-1.5 py-0.5 text-xs" />`,
      "skeleton-block-shell": `<div className="space-y-3 rounded-lg border border-border p-4" />`,
    };
    for (const rule of RULES) {
      const sample = samples[rule.id];
      if (sample !== undefined) expect(rule.violationsIn(sample), rule.id).toBe(true);
    }
    expect(importantClasses(`className="mb-0 text-sm"`)).toEqual([]);
    expect(RULES[0].violationsIn(`import { Button } from "antd";`)).toBe(false);
    expect(RULES[3].violationsIn(`className="w-[calc(100%-2rem)]"`)).toBe(false);
  });

  it("ref-chip-shell 命中手写家族串、放过组件自身与静态胶囊", () => {
    const rule = RULES.find((item) => item.id === "ref-chip-shell");
    expect(rule).toBeDefined();
    expect(
      rule?.violationsIn(`className="rounded-md border border-border px-1.5 py-0.5 text-foreground"`),
    ).toBe(true);
    expect(
      rule?.violationsIn(`className="rounded-sm border border-border px-1.5 py-0.5 hover:bg-muted"`),
    ).toBe(true);
    expect(
      rule?.violationsIn(`className="rounded border border-border px-1.5 py-0.5 text-xs"`),
    ).toBe(false);
    expect(rule?.allow?.("components/ui/ref-chip.tsx")).toBe(true);
    expect(rule?.allow?.("pages/EntityDetail.tsx")).toBe(false);
  });

  it("skeleton-block-shell 命中手写壳串、放过组件自身与人物页例外", () => {
    const rule = RULES.find((item) => item.id === "skeleton-block-shell");
    expect(rule).toBeDefined();
    expect(
      rule?.violationsIn(`<div className="space-y-3 rounded-lg border border-border p-4">`),
    ).toBe(true);
    expect(
      rule?.violationsIn(`<div className="space-y-3 rounded-md border border-border p-4">`),
    ).toBe(true);
    expect(
      rule?.violationsIn(`<div className="space-y-2 rounded-md border border-border p-4">`),
    ).toBe(false);
    expect(rule?.allow?.("components/ui/skeleton-block.tsx")).toBe(true);
    expect(rule?.allow?.("components/character/character-detail.tsx")).toBe(true);
    expect(rule?.allow?.("pages/EntityDetail.tsx")).toBe(false);
  });

  it("raw-error-card 命中手写错误面、放过骨架与 ErrorBanner 壳", () => {
    const rule = RULES.find((item) => item.id === "raw-error-card");
    expect(
      rule?.violationsIn(
        `<div className="rounded-md border border-border p-4 text-sm text-muted-foreground">`,
      ),
    ).toBe(true);
    expect(
      rule?.violationsIn(`<div className="space-y-3 rounded-md border border-border p-4">`),
    ).toBe(false);
    expect(
      rule?.violationsIn(`<div key={col} className="rounded-md border border-border p-4">`),
    ).toBe(false);
    expect(
      rule?.violationsIn(
        `"rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"`,
      ),
    ).toBe(false);
    expect(rule?.allow).toBeUndefined();
  });

  it("no-dynamic-class 命中拼接、放过字面量", () => {
    expect(dynamicClassConcat("className={`bg-tag-${tint}`}")).toBe(true);
    expect(dynamicClassConcat("className={`${base} bg-tag-sky`}")).toBe(false);
    expect(dynamicClassConcat('className={cn("bg-tag-sky", active && "ring-1")}')).toBe(false);
  });

  it("button-variant-color 命中无 color 的 variant、放过合法写法", () => {
    expect(buttonVariantWithoutColor(`<Button variant="text">x</Button>`)).toBe(true);
    expect(buttonVariantWithoutColor(`<Button\n  variant="filled"\n  icon={<A />}\n/>`)).toBe(true);
    expect(buttonVariantWithoutColor(`<Button color="default" variant="text" />`)).toBe(false);
    expect(buttonVariantWithoutColor(`<Button type="primary" danger />`)).toBe(false);
  });

  it("danger-color-variant 命中被忽略的 danger 糖、放过合法写法", () => {
    expect(dangerIgnoredByColorVariant(`<Button\n  color="default"\n  variant="text"\n  danger\n/>`)).toBe(true);
    expect(dangerIgnoredByColorVariant(`<Button color="default" variant="text" danger />`)).toBe(true);
    expect(dangerIgnoredByColorVariant(`<Button color="danger" variant="text" />`)).toBe(false);
    expect(dangerIgnoredByColorVariant(`<Button type="primary" danger />`)).toBe(false);
    expect(dangerIgnoredByColorVariant(`<Button color="x" variant="y" dangerouslySetInnerHTML={{ __html: "" }} />`)).toBe(false);
  });

  it("antd-root-override 命中根元素、放过子元素", () => {
    expect(antdRootOverrides(`<Button className="w-20">提交</Button>`)).toBe(true);
    expect(antdRootOverrides(`<Input className="h-8" />`)).toBe(true);
    expect(antdRootOverrides(`<Button icon={<DeleteOutlined className="text-sm" />} />`)).toBe(
      false,
    );
    expect(antdRootOverrides(`<div className="w-52"><Input value="" /></div>`)).toBe(false);
    expect(antdRootOverrides(`<Button className="mb-1" block />`)).toBe(false);
    expect(antdRootOverrides(`<div className="w-52 text-sm" />`)).toBe(false);
    expect(antdRootOverrides(`<InputNumber className="w-full" />`)).toBe(true);
    expect(antdRootOverrides(`<InputNumber className="w-32" />`)).toBe(true);
    expect(antdRootOverrides(`<Input className="w-full" />`)).toBe(false);
    expect(antdRootOverrides(`<InputNumber style={{ width: "100%" }} />`)).toBe(false);
  });

  it("dead-token 命中「只声明不消费」、放过门面映射 / 字面量 / 半径与字体", () => {
    const decls: CssVarDecl[] = [
      { name: "--dead-one", value: "var(--nope)", path: "index.css", line: 7 },
      { name: "--color-live", value: "var(--live)", path: "index.css", line: 8 },
      { name: "--live", value: "#fff", path: "index.css", line: 9 },
      { name: "--radius-sm", value: "4px", path: "index.css", line: 10 },
      { name: "--font-sans", value: "system-ui", path: "index.css", line: 11 },
      { name: "--paper-cream", value: "#fbf7ee", path: "index.css", line: 12 },
    ];
    const haystack = [
      'className="bg-live rounded-sm font-sans"',
      'style={{ background: "var(--paper-cream)" }}',
    ].join("\n");
    expect(findDeadVars(decls, haystack)).toEqual(["index.css:7  --dead-one"]);
    expect(stripVarDeclarations("--color-live: var(--live);")).toBe("");
  });
});

describe("实体类型中文名的单一来源（2026-11 收敛后守卫）", () => {
  it("源码里不得出现手抄的类型→中文名表（只能派生 shared ENTITY_TYPE_LABELS）", () => {
    const offenders = FILES.filter((file) => /character:\s*"人物"/.test(file.text)).map((file) => file.path);
    expect(offenders).toEqual([]);
  });
});
