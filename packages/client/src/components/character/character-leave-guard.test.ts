// 人物离开守卫接线守卫：人物详情持有 dirty 表单（姓名 + data 差异），工作台有多个导航落点，
// 漏一处的表现是「未保存的修改静默丢失」——不报错、不崩、类型与其它测试全绿（离开守卫的失效形态一贯如此）。
// 为什么是源码扫描（同 `components/settings/settings-leave-guard.test.ts`）：把每一处落点都在运行时
// 变成 dirty 态再点击，需要 jsdom + 逐条交互夹具；这条扫描的断言对象就是卡上的接线口径本身。
//
// 两条口径（`AGENTS.md` 离开守卫条）：
// - **注册者恒为 1 = 持有脏表单的叶子**（`character-detail.tsx`），工作台壳只调模块级 `confirmLeave()`；
// - 切换角色的每一处 `navigate` 都得先过闸门；只有两处显式豁免（见 `EXEMPT_SITES`）。
//
// 闸门的判定范围是**该 navigate 所在的函数体**（含它逐层所属的匿名回调体），**不是「该行以上全文」**：
// 文件里 `selectCharacter` / `backToList` 都在前面调过 `confirmLeave()`，取前缀就等于任意靠后的未守卫
// 导航都能借用它们过关（实测：在 `const rail` 前插一处无守卫导航，前缀版仍全绿）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DIR = fileURLToPath(new URL(".", import.meta.url));

const DETAIL = "character-detail.tsx";
const WORKBENCH = "../../pages/CharacterWorkbench.tsx";

/**
 * 两处显式豁免：`anchor` = 源码里该处函数体内的逐字锚点（行号会漂，不拿行号当锚），
 * `reason` = 豁免理由（同时充当断言失败时的说明）。
 * - 自动选首个：列表就绪后推导选中，此刻详情未挂载、无稿可丢；
 * - 新建成功：守卫已在 `openCreate` **开窗前**问过，此刻新角色已建成——再问只会留下一个
 *   用户没打算切过去的新角色，所以源码里用「不加离开守卫」那行注释登记这条口径。
 */
const EXEMPT_SITES = [
  { anchor: "resolveListRouteSelection", reason: "自动选首个（详情未挂载，无稿可丢）" },
  { anchor: "不加离开守卫", reason: "新建成功后切到新角色（守卫已在开窗前问过）" },
] as const;
/** 切换角色的导航表达式（工作台里只有这一种写法） */
const CHARACTER_NAVIGATE = 'navigate(entityDetailPath("character"';

function read(relative: string): string {
  return readFileSync(DIR + relative, "utf8");
}

/** 一个花括号块（源码偏移，端点为 `{` 与配对的 `}`） */
type BraceBlock = { start: number; end: number };

/**
 * 源码里的全部花括号块。字符串 / 模板 / 注释里的花括号不参与配对——
 * 文案与 JSX 模板（`key={`character:${id}`}`）里的括号会把配对带偏。
 */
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

/** 该块是不是**模块级**函数本体（`export default function Page(` 那一层，缩进恒 0）：闸门范围到它为止，且不含它 */
function isModuleLevelFunctionBody(source: string, block: BraceBlock): boolean {
  const lineStart = source.lastIndexOf("\n", block.start) + 1;
  const prefix = source.slice(lineStart, block.start);
  return /^(?:export\s+)?(?:default\s+)?(?:function\s+\w+|const\s+\w+\s*=)/.test(prefix);
}

/**
 * 命中点的「闸门范围」= 它所在的最内层块体，再逐层向外累加各层块体，直到（不含）模块级函数本体。
 * - **逐层累加**是必需的：`void confirmLeave().then((ok) => { navigate(...) })` 里闸门写在外层，只看最内层块会把它判成未过闸；
 * - **组件本体不算范围**：否则文件里任一处的 `confirmLeave()` 就等于给后面任意一处未守卫的导航作证。
 */
function gateScope(source: string, offset: number, blocks: BraceBlock[]): string {
  const chain = blocks
    .filter((block) => block.start < offset && offset < block.end)
    .sort((a, b) => b.start - a.start); // 起得更晚 = 更靠内
  const parts: string[] = [];
  for (const block of chain) {
    if (isModuleLevelFunctionBody(source, block)) break;
    parts.push(source.slice(block.start, block.end + 1));
  }
  return parts.join("\n");
}

/** 每一处 `navigate(entityDetailPath("character"…))`：行号 + 它所在函数体的源码 */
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

/** 取一个函数体（`function <name>(…)` 到缩进 2 的收尾 `}`）：只在本文件的排版纪律下可用 */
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
    const source = read(DETAIL);
    expect(source).toContain("useUnsavedGuard(dirty, confirmDiscard)");
    // 确认文案：切换/返回会丢的是「当前角色」的修改
    expect(source).toContain("放弃未保存的修改？");
    expect(source).toContain("当前角色的修改尚未保存，切换后将丢失");
  });

  it("工作台壳不注册守卫（模块槽单槽，两级会互相覆盖 / 双弹）", () => {
    expect(read(WORKBENCH)).not.toContain("useUnsavedGuard");
  });

  it("切换角色的每一处 navigate 都在**所在函数体**内过 confirmLeave()（白名单 = 两处显式豁免）", () => {
    const sites = characterNavigateSites(read(WORKBENCH));
    // 每条豁免必须恰好好命中一处：一条不中 = 豁免空转，中多处 = 白名单变漏斗
    const exemptLines = EXEMPT_SITES.map(({ anchor, reason }) => {
      const lines = sites.filter((site) => site.scope.includes(anchor)).map((site) => site.line);
      expect(lines, `豁免「${reason}」应恰好命中一处 navigate`).toHaveLength(1);
      return lines[0];
    });
    // 两条豁免不可重叠（同一处被两条白名单兜住 = 少了一处真闸门）
    expect(new Set(exemptLines).size).toBe(EXEMPT_SITES.length);
    const gated = sites.filter((site) => !exemptLines.includes(site.line));
    const ungated = gated.filter((site) => !site.scope.includes("confirmLeave()"));
    expect(ungated.map((site) => site.line)).toEqual([]);
    // 真的存在需要过闸门的落点（否则上面的过滤是在空转）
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
    // 开窗只允许发生在 openCreate 里（任何入口直接开窗 = 绕过了闸门）
    expect(count(source, "setCreateOpen(true)")).toBe(1);
    expect(count(source, "onClick={openCreate}")).toBe(3);
    const body = functionBody(source, "openCreate");
    const gate = body.indexOf("confirmLeave()");
    expect(gate).toBeGreaterThan(-1);
    expect(body.indexOf("setCreateOpen(true)")).toBeGreaterThan(gate);
  });
});
