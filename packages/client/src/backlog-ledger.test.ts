// 文档守卫：`docs/design/backlog.md` 的契约（一条一行、必带触发与落点、标题唯一且可引用）。
//
// 为什么需要它：这份文件曾经长到 846 行 / 267 条且只增不减——条目混进了"已修"历史、
// 标题拿登记日期当标识、跨文档引用指向早已改名的小节。形态靠自觉守不住，所以把契约
// 写成可执行断言。**它只保形态，证不了内容真伪**：条目是否仍成立仍要靠复核。
//
// 扫描面：
// 1. 本文件（结构 / 字段 / 标题规则 / 修复史词 / 分区 / 行数上限）；
// 2. `docs/**` 与 `packages/*/src/**`（引用完整性：`backlog.md`「标题」必须真的存在）。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const BACKLOG = join(REPO_ROOT, "docs", "design", "backlog.md");
const SELF = relative(REPO_ROOT, fileURLToPath(import.meta.url)).split(sep).join("/");

/** 行数上限 = 交付行数 + 15（实交付 124 行）：超了就说明又只增不减了，先合并 / 删旧条，**不要抬上限** */
const MAX_LINES = 140;

/** 分区必须与 docs-map 的设计域对齐；改分区要同步改这里（否则条目会静默丢归属） */
const SECTIONS = [
  "1 契约与数据",
  "2 聊天与 Agent",
  "3 写作面",
  "4 结构与导航",
  "5 设定与素材",
  "6 AI 衍生面",
  "7 平台",
  "8 工程与验证",
];

/** 标题禁项：登记日期 / 批次代号 / 优先级标记——它们把"主题"挤成了"时间戳" */
const TITLE_FORBIDDEN: [RegExp, string][] = [
  [/\d{4}-\d{2}/, "登记日期"],
  [/\d{4}-\d{1,2}-\d{1,2}/, "登记日期"],
  [/卡\s?片?\s?\d|\bS\d{1,2}\.\d|\bG\d+\b|\bF\d+\b/, "批次代号"],
  [/\bP[0-3]\b|低危|中低危|低优先级/, "优先级标记"],
];

/** 修复史词：落地即删，条目里不留"已修 / 已清"这类痕迹 */
const HISTORY_WORDS = /已修|已清|已落地|已兑现|已收口|已对齐|已补齐|已解决/;

const ENTRY = /^- \*\*(.+?)\*\* — 触发：(.+?) · 落点：(.+)$/;

type Entry = { title: string; line: number; section: string };

function readBacklog(): { lines: string[]; entries: Entry[]; sections: string[] } {
  const lines = readFileSync(BACKLOG, "utf8").split(/\r?\n/);
  const entries: Entry[] = [];
  const sections: string[] = [];
  let section = "";
  lines.forEach((line, index) => {
    const heading = /^## (.+)$/.exec(line);
    if (heading !== null) {
      section = heading[1].trim();
      if (section !== "目录") sections.push(section);
      return;
    }
    const entry = ENTRY.exec(line);
    if (entry !== null) entries.push({ title: entry[1], line: index + 1, section });
  });
  return { lines, entries, sections };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(md|ts|tsx|cts|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

function referencedTitles(files: string[]): { title: string; file: string }[] {
  const out: { title: string; file: string }[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/backlog\.md`?」?「([^」\n]+)」/g)) {
      out.push({ title: match[1].trim(), file: relative(REPO_ROOT, file).split(sep).join("/") });
    }
  }
  return out;
}

describe("backlog 契约", () => {
  it(`行数不超过 ${MAX_LINES}（超了先合并 / 删旧条，不要抬上限）`, () => {
    const { lines } = readBacklog();
    const count = lines.filter((line) => line.trim() !== "").length;
    expect(count, `实际 ${count} 行`).toBeLessThanOrEqual(MAX_LINES);
  });

  it("分区与设计域一一对齐（不多不少，目录除外）", () => {
    expect(readBacklog().sections).toEqual(SECTIONS);
  });

  it("每条都是一行且带「触发」与「落点」（缺一行就退回散文）", () => {
    const { lines, entries } = readBacklog();
    const listItems = lines.filter((line) => line.startsWith("- "));
    expect(entries.length, "条目数与 `- **…**` 行数不一致（有条目没写成一行契约）").toBe(listItems.length);
    expect(entries.length).toBeGreaterThan(0);
    for (const { title, line } of entries) {
      expect(title.length, `第 ${line} 行标题过长`).toBeLessThanOrEqual(60);
    }
  });

  it("条目标题唯一（跨文档引用只认标题，重复即断引用）", () => {
    const { entries } = readBacklog();
    const seen = new Map<string, number>();
    for (const { title, line } of entries) {
      const first = seen.get(title);
      expect(first, `标题重复（第 ${first} 行与第 ${line} 行）：${title}`).toBeUndefined();
      seen.set(title, line);
    }
  });

  it("标题不写登记日期 / 批次代号 / 优先级标记", () => {
    const { entries } = readBacklog();
    const hits = entries.flatMap(({ title, line }) =>
      TITLE_FORBIDDEN.filter(([pattern]) => pattern.test(title)).map(
        ([, reason]) => `第 ${line} 行含${reason}：${title}`,
      ),
    );
    expect(hits).toEqual([]);
  });

  it("全文不写修复史词（落地即删，历史只留在 git 与 CHANGELOG）", () => {
    const { lines } = readBacklog();
    const hits = lines
      .map((line, index) => ({ line, no: index + 1 }))
      .filter(({ line }) => HISTORY_WORDS.test(line))
      .map(({ line, no }) => `第 ${no} 行：${line.trim().slice(0, 60)}`);
    expect(hits).toEqual([]);
  });
});

describe("backlog 引用完整性", () => {
  const backlogTitles = (): Set<string> => new Set(readBacklog().entries.map((e) => e.title));

  it("文档与代码里 `backlog.md「标题」` 的标题确实存在（防悬空指针）", () => {
    const files = [
      ...walk(join(REPO_ROOT, "docs")),
      ...walk(join(REPO_ROOT, "packages")),
      join(REPO_ROOT, "AGENTS.md"),
      join(REPO_ROOT, "README.md"),
    ].filter((file) => relative(REPO_ROOT, file).split(sep).join("/") !== SELF);
    const titles = backlogTitles();
    const broken = referencedTitles(files).filter(({ title }) => !titles.has(title));
    expect(broken.map(({ title, file }) => `${file} → 「${title}」`)).toEqual([]);
  });

  it("守卫覆盖面非空（防路径写错导致静默全绿）", () => {
    const files = walk(join(REPO_ROOT, "docs"));
    expect(files.length).toBeGreaterThan(20);
    expect(backlogTitles().size).toBeGreaterThan(50);
  });
});
