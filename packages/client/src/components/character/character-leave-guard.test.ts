import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DIR = fileURLToPath(new URL(".", import.meta.url));

const DETAIL = "character-detail.tsx";
const SHARED = "../../pages/EntityDetail.tsx";
const WORKBENCH = "../../pages/CharacterWorkbench.tsx";

const EXEMPT_SITES = [
  { anchor: "resolveListRouteSelection", reason: "自动选首个（详情未挂载，无稿可丢）" },
  { anchor: "setReloadTick((t) => t + 1)", reason: "新建成功后切到新角色（守卫已在开窗前问过）" },
] as const;
const CHARACTER_NAVIGATE = 'navigate(entityDetailPath("character"';

function read(relative: string): string {
  return readFileSync(DIR + relative, "utf8");
}

type BraceBlock = { start: number; end: number };

function braceBlocks(source: string): BraceBlock[] {
  const blocks: BraceBlock[] = [];
  const open: number[] = [];
  let quote: string | null = null;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote !== null) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && next === "/") {
      const eol = source.indexOf("\n", i);
      i = eol === -1 ? source.length : eol;
      continue;
    }
    if (ch === "/" && next === "*") {
      const close = source.indexOf("*/", i + 2);
      i = close === -1 ? source.length : close + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") open.push(i);
    else if (ch === "}" && open.length > 0) blocks.push({ start: open.pop() ?? i, end: i });
  }
  return blocks;
}

function isModuleLevelFunctionBody(source: string, block: BraceBlock): boolean {
  const lineStart = source.lastIndexOf("\n", block.start) + 1;
  const prefix = source.slice(lineStart, block.start);
  return /^(?:export\s+)?(?:default\s+)?(?:function\s+\w+|const\s+\w+\s*=)/.test(prefix);
}

function gateScope(source: string, offset: number, blocks: BraceBlock[]): string {
  const chain = blocks
    .filter((block) => block.start < offset && offset < block.end)
    .sort((a, b) => b.start - a.start);
  const parts: string[] = [];
  for (const block of chain) {
    if (isModuleLevelFunctionBody(source, block)) break;
    parts.push(source.slice(block.start, block.end + 1));
  }
  return parts.join("\n");
}

function characterNavigateSites(source: string): { line: number; scope: string }[] {
  const blocks = braceBlocks(source);
  const sites: { line: number; scope: string }[] = [];
  let lineStart = 0;
  source.split("\n").forEach((text, index) => {
    const column = text.indexOf(CHARACTER_NAVIGATE);
    if (column !== -1) {
      sites.push({ line: index + 1, scope: gateScope(source, lineStart + column, blocks) });
    }
    lineStart += text.length + 1;
  });
  return sites;
}

function functionBody(source: string, name: string): string {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\n  }", start);
  return start === -1 ? "" : source.slice(start, end === -1 ? undefined : end);
}

function count(source: string, needle: string): number {
  return source.split(needle).length - 1;
}

describe("人物离开守卫", () => {
  it("人物详情（叶子，dirty 的持有者）自注册 useUnsavedGuard", () => {
    const shared = read(SHARED);
    expect(shared).toContain("useUnsavedGuard(dirty, confirmDiscard)");
    expect(shared).toContain("放弃未保存的修改？");
    expect(read(DETAIL)).toContain('useDetailDiscardGuard(dirty, "当前角色的修改尚未保存，切换后将丢失")');
  });

  it("工作台壳不注册守卫（模块槽单槽，两级会互相覆盖 / 双弹）", () => {
    expect(read(WORKBENCH)).not.toContain("useUnsavedGuard");
  });

  it("切换角色的每一处 navigate 都在**所在函数体**内过 confirmLeave()（白名单 = 两处显式豁免）", () => {
    const sites = characterNavigateSites(read(WORKBENCH));
    const exemptLines = EXEMPT_SITES.map(({ anchor, reason }) => {
      const lines = sites.filter((site) => site.scope.includes(anchor)).map((site) => site.line);
      expect(lines, `豁免「${reason}」应恰好命中一处 navigate`).toHaveLength(1);
      return lines[0];
    });
    expect(new Set(exemptLines).size).toBe(EXEMPT_SITES.length);
    const gated = sites.filter((site) => !exemptLines.includes(site.line));
    const ungated = gated.filter((site) => !site.scope.includes("confirmLeave()"));
    expect(ungated.map((site) => site.line)).toEqual([]);
    expect(gated.length).toBeGreaterThan(0);
  });

  it("rail 切人走 selectCharacter，且同 id 早退（已选中行也会触发 onSelect）", () => {
    const source = read(WORKBENCH);
    expect(source).toContain("onSelect={selectCharacter}");
    expect(source).toContain("if (nextId === (id ?? null)) return;");
  });

  it("窄屏「人物列表」返回条先过 confirmLeave()", () => {
    const source = read(WORKBENCH);
    expect(source).toContain("onClick={backToList}");
    const body = functionBody(source, "backToList");
    const gate = body.indexOf("confirmLeave()");
    expect(gate).toBeGreaterThan(-1);
    expect(body.indexOf("navigate(LIST_ROUTE)")).toBeGreaterThan(gate);
  });

  it("三处新建入口统一在**开窗前**过 confirmLeave()", () => {
    const source = read(WORKBENCH);
    expect(count(source, "setCreateOpen(true)")).toBe(1);
    expect(count(source, "onClick={openCreate}")).toBe(3);
    const body = functionBody(source, "openCreate");
    const gate = body.indexOf("confirmLeave()");
    expect(gate).toBeGreaterThan(-1);
    expect(body.indexOf("setCreateOpen(true)")).toBeGreaterThan(gate);
  });
});
