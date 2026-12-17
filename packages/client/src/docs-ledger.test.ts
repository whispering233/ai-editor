import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const DOCS_ROOT = join(REPO_ROOT, "docs");
const TASKS_DOC = "docs/design/tasks.md";
const CONTRACT_ROOTS = ["docs/design/", "docs/api/", "docs/db/", "docs/ui/"];
const MAX_DOC_LINES = 500;

const BATCH_CODE =
  /卡\s?片?\s?\d{1,2}(?!\d)(?!\s?(?:px|行|个|高|宽|档))|卡\s?[A-Z]\d{1,2}(?!\d)|\bS\d{1,2}\.\d|\bG\d+\b|\bF\d+\b|\bT\d{1,2}\.\d|\bT\d{2}\b/;
const Q_MARKER = /\bQ\d+\b|裁决\s*[A-Za-z]|决策记录|设计决策/;
const AMBIGUOUS_REF = /(?:设计文档|设计)\s*§/;
const DATE_MARKER = /20\d{2}[-/.][0-9]{1,2}(?!\d)|20\d{2}年[0-9]{1,2}月/;
const VERSION_MARKER = /\bv0\.\d+/;
const HISTORY_MARKER =
  /(?<!因)此前|旧实现|旧口径|旧行为|旧版能力|原为|曾为|本批|历史遗留|换芯前|收口前|已转成|随之取消|原先|不再有|不再使用|已废弃/;

type Doc = { path: string; text: string; lines: string[] };

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function walkDocs(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (isDirectory(full)) {
      walkDocs(full, out);
      continue;
    }
    if (isFile(full) && entry.endsWith(".md")) out.push(full);
  }
}

function readDocs(): Doc[] {
  const paths: string[] = [];
  walkDocs(DOCS_ROOT, paths);
  return paths
    .map((full) => relative(REPO_ROOT, full).split(sep).join("/"))
    .filter((path) => path !== TASKS_DOC)
    .sort()
    .map((path) => {
      const text = readFileSync(join(REPO_ROOT, path), "utf8");
      return { path, text, lines: text.split(/\r?\n/) };
    });
}

const docs = readDocs();
const docsByBasename = new Map<string, string[]>();
for (const doc of docs) {
  const name = basename(doc.path);
  docsByBasename.set(name, [...(docsByBasename.get(name) ?? []), doc.path]);
}

function lineCountOf(doc: Doc): number {
  return doc.text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").length;
}

function isContract(path: string): boolean {
  return CONTRACT_ROOTS.some((prefix) => path.startsWith(prefix));
}

function fencedFlags(lines: string[]): boolean[] {
  let inFence = false;
  return lines.map((line) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return true;
    }
    return inFence;
  });
}

function resolveDocPath(
  raw: string,
  fromPath: string,
  byBasename: Map<string, string[]>,
  existing: Set<string>,
): string | null {
  const clean = raw.split("#")[0].replace(/^<|>$/g, "").trim();
  if (clean === "" || /^[a-z][a-z0-9+.-]*:/i.test(clean)) return null;
  const candidates: string[] = [];
  if (clean.startsWith("docs/")) candidates.push(clean);
  else if (clean.startsWith(".")) {
    candidates.push(relative(REPO_ROOT, resolve(REPO_ROOT, dirname(fromPath), clean)));
  } else if (clean.includes("/")) {
    candidates.push(relative(REPO_ROOT, resolve(REPO_ROOT, dirname(fromPath), clean)));
    candidates.push(clean);
    candidates.push("docs/" + clean);
  } else {
    candidates.push(relative(REPO_ROOT, resolve(REPO_ROOT, dirname(fromPath), clean)));
    candidates.push(...(byBasename.get(clean) ?? []));
  }
  for (const candidate of candidates) {
    const normalized = candidate.split(sep).join("/");
    if (existing.has(normalized)) return normalized;
    if (existsSync(join(REPO_ROOT, normalized))) return normalized;
  }
  return null;
}

function headingNumbers(text: string): Set<string> {
  const numbers = new Set<string>();
  for (const match of text.matchAll(/^#{1,6}\s+([0-9]+(?:\.[0-9]+)*)[.\s、]/gm)) {
    numbers.add(match[1]);
  }
  return numbers;
}

function headingSlugs(text: string): Set<string> {
  const slugs = new Set<string>();
  for (const match of text.matchAll(/^#{1,6}\s+(.*)$/gm)) {
    const slug = match[1]
      .replace(/`/g, "")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/\s+/g, "-");
    slugs.add(slug);
  }
  return slugs;
}

function linkIssues(doc: Doc, allDocs: Map<string, Doc>): string[] {
  const issues: string[] = [];
  const flags = fencedFlags(doc.lines);
  doc.lines.forEach((line, index) => {
    if (flags[index]) return;
    for (const match of line.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const href = match[1];
      if (/^(?:https?:|mailto:)/i.test(href)) continue;
      if (href.startsWith("#")) {
        const target = allDocs.get(doc.path);
        if (target && !headingSlugs(target.text).has(href.slice(1))) {
          issues.push(`${doc.path}:${index + 1} 锚点不存在 ${href}`);
        }
        continue;
      }
      const [pathPart, fragment] = href.split("#");
      if (pathPart === "") continue;
      const targetPath = resolveDocPath(
        pathPart,
        doc.path,
        docsByBasename,
        new Set(allDocs.keys()),
      );
      if (targetPath === null) {
        issues.push(`${doc.path}:${index + 1} 链接目标不存在 ${href}`);
        continue;
      }
      if (fragment !== undefined && targetPath.endsWith(".md")) {
        const target = allDocs.get(targetPath);
        if (target && !headingSlugs(target.text).has(fragment)) {
          issues.push(`${doc.path}:${index + 1} 锚点不存在 ${href}`);
        }
      }
    }
  });
  return issues;
}

function sectionRefIssues(doc: Doc, allDocs: Map<string, Doc>): string[] {
  const issues: string[] = [];
  doc.lines.forEach((line, index) => {
    const mentionPattern = /\[[^\]]*\]\(([^)\s]+)\)|(?:docs\/|\.\.?\/)?[A-Za-z0-9_./-]+\.md/g;
    const mentions = [...line.matchAll(mentionPattern)]
      .map((match) => ({
        index: match.index ?? 0,
        end: (match.index ?? 0) + match[0].length,
        raw: match[1] ?? match[0],
      }))
      .filter((mention) => mention.raw.split("#")[0].endsWith(".md"))
      .sort((a, b) => a.index - b.index);
    for (const match of line.matchAll(/§\s*([0-9]+(?:\.[0-9]+)*)/g)) {
      const start = match.index ?? 0;
      const before = line.slice(0, start);
      if (/(?:RFC|rfc)\s*\d+\s*$/.test(before)) continue;
      const previous = mentions.filter((mention) => mention.end <= start).at(-1);
      let targetPath = doc.path;
      if (previous) {
        const gap = line.slice(previous.end, start);
        if (gap.length <= 40 && !/[。；，]/.test(gap) && !/(?:本文件|同文件)/.test(gap)) {
          const resolved = resolveDocPath(
            previous.raw,
            doc.path,
            docsByBasename,
            new Set(allDocs.keys()),
          );
          if (resolved !== null) targetPath = resolved;
        }
      }
      const target = allDocs.get(targetPath);
      const numbers = target ? headingNumbers(target.text) : new Set<string>();
      const numbersToCheck = [match[1]];
      const after = line.slice((match.index ?? 0) + match[0].length);
      const range = after.match(/^\s*[–—-]\s*§?\s*([0-9]+(?:\.[0-9]+)*)/);
      if (range) numbersToCheck.push(range[1]);
      for (const number of numbersToCheck) {
        if (!numbers.has(number)) {
          issues.push(`${doc.path}:${index + 1} §${number} 不存在于 ${targetPath}`);
        }
      }
    }
  });
  return issues;
}

function anchorDefinitions(allDocs: Doc[]): Set<string> {
  const defs = new Set<string>();
  for (const doc of allDocs) {
    for (const match of doc.text.matchAll(/\*\*`([a-z][a-z0-9]*(?:-[a-z0-9]+)*)`/g)) {
      defs.add(match[1]);
    }
    for (const match of doc.text.matchAll(/^#{1,6}\s+.*?`([a-z][a-z0-9]*(?:-[a-z0-9]+)*)`/gm)) {
      defs.add(match[1]);
    }
    for (const match of doc.text.matchAll(/^\d+\.\s+`([a-z][a-z0-9]*(?:-[a-z0-9]+)*)`/gm)) {
      defs.add(match[1]);
    }
    for (const match of doc.text.matchAll(/^  ([a-z][a-z0-9]*(?:-[a-z0-9]+)*):\s*$/gm)) {
      defs.add(match[1]);
    }
  }
  return defs;
}

function isLikelyAnchorToken(token: string): boolean {
  if (!token.includes("-")) return false;
  return !/^(?:text|bg|border|rounded|px|py|pl|pr|pt|pb|mt|mb|ml|mr|gap|flex|grid|items|justify|opacity|w|h|min|max|font|leading|space|select|pointer|overflow|whitespace|sr|line|col|ring|shadow|divide|shrink|grow|basis|aspect|object|fill|stroke|underline|truncate|z|inset|top|left|right|bottom|translate|scale|rotate|duration|ease|transition|animate|cursor|touch|will|resize|scroll|snap|origin|backdrop|filter|blur|brightness|contrast|grayscale|hue|invert|saturate|sepia|accent|caret|appearance|outline|placeholder|hover|focus|active|disabled|enabled|group|peer|dark|data|aria|did|before|will|ready|window)-/.test(
    token,
  );
}

function anchorIssues(doc: Doc, defs: Set<string>): string[] {
  const issues: string[] = [];
  const patterns = [
    { regex: /§[A-Za-z][A-Za-z0-9 &]*\s*`([a-z][a-z0-9]*(?:-[a-z0-9]+)*)`/g, filtered: false },
    { regex: /\.md`?\s*`([a-z][a-z0-9]*(?:-[a-z0-9]+)*)`/g, filtered: true },
    { regex: /(?:见|同|页|先例\s*=)\s*(?:本文件|同文件)?\s*`([a-z][a-z0-9]*(?:-[a-z0-9]+)*)`/g, filtered: true },
  ];
  doc.lines.forEach((line, index) => {
    for (const pattern of patterns) {
      for (const match of line.matchAll(pattern.regex)) {
        const token = match[1];
        if (pattern.filtered && !isLikelyAnchorToken(token)) continue;
        if (!defs.has(token)) {
          issues.push(`${doc.path}:${index + 1} 命名锚点不存在 ${token}`);
        }
      }
    }
  });
  return issues;
}

function markerIssues(doc: Doc): string[] {
  const issues: string[] = [];
  const flags = fencedFlags(doc.lines);
  if (AMBIGUOUS_REF.test(doc.text)) {
    doc.lines.forEach((line, index) => {
      if (AMBIGUOUS_REF.test(line)) issues.push(`${doc.path}:${index + 1} 引用缺文件名`);
    });
  }
  if (!isContract(doc.path)) return issues;
  doc.lines.forEach((line, index) => {
    if (flags[index]) return;
    if (BATCH_CODE.test(line)) issues.push(`${doc.path}:${index + 1} 批次/任务代号`);
    if (Q_MARKER.test(line)) issues.push(`${doc.path}:${index + 1} 历史决策标记`);
    if (DATE_MARKER.test(line)) issues.push(`${doc.path}:${index + 1} 正文日期`);
    if (VERSION_MARKER.test(line)) issues.push(`${doc.path}:${index + 1} 版本号`);
    if (HISTORY_MARKER.test(line)) issues.push(`${doc.path}:${index + 1} 历史叙述`);
  });
  return issues;
}

function allIssues(forceDocs = docs): string[] {
  const byPath = new Map(forceDocs.map((doc) => [doc.path, doc]));
  return forceDocs.flatMap((doc) => [
    ...(lineCountOf(doc) > MAX_DOC_LINES ? [`${doc.path} 超过 ${MAX_DOC_LINES} 行`] : []),
    ...linkIssues(doc, byPath),
    ...sectionRefIssues(doc, byPath),
    ...anchorIssues(doc, anchorDefinitions(forceDocs)),
    ...markerIssues(doc),
  ]);
}

describe("文档守卫（docs-ledger）", () => {
  it("覆盖全部 docs Markdown 且排除临时任务卡", () => {
    expect(docs.length).toBeGreaterThan(55);
    expect(docs.some((doc) => doc.path.startsWith("docs/api/"))).toBe(true);
    expect(docs.some((doc) => doc.path.startsWith("docs/research/"))).toBe(true);
    expect(docs.some((doc) => doc.path === TASKS_DOC)).toBe(false);
    expect(existsSync(join(REPO_ROOT, TASKS_DOC))).toBe(true);
  });

  it("全部文档通过行数、链接、章节、命名锚点与合同文档标记检查", () => {
    expect(allIssues()).toEqual([]);
  });

  it("规则自检：负样本会被拦下", () => {
    const base: Doc = {
      path: "docs/design/sample.md",
      text: "## 1. 现行规则\n\n见 [`other.md`](./other.md) §1。\n",
      lines: ["## 1. 现行规则", "", "见 [`other.md`](./other.md) §1。"],
    };
    const other: Doc = {
      path: "docs/design/other.md",
      text: "## 1. 目标\n",
      lines: ["## 1. 目标"],
    };
    const map = new Map([
      [base.path, base],
      [other.path, other],
    ]);
    expect(sectionRefIssues(base, map)).toEqual([]);
    expect(linkIssues(base, map)).toEqual([]);

    expect(sectionRefIssues({ ...base, text: "见 §9\n", lines: ["见 §9"] }, map)).not.toEqual([]);
    expect(
      linkIssues({ ...base, text: "[x](./missing.md)\n", lines: ["[x](./missing.md)"] }, map),
    ).not.toEqual([]);
    expect(
      anchorIssues({ ...base, lines: ["见 `missing-anchor`"] }, new Set(["dialog"])),
    ).not.toEqual([]);
    expect(BATCH_CODE.test("历史（G2）")).toBe(true);
    expect(BATCH_CODE.test("T01 文档清理")).toBe(true);
    expect(BATCH_CODE.test("（卡 8.2 oracle 登记）")).toBe(true);
    expect(BATCH_CODE.test("（卡片 5.4 / 5.5）")).toBe(true);
    expect(BATCH_CODE.test("与 S13.3 分层一致")).toBe(true);
    expect(BATCH_CODE.test("取代 F9 的 propose_reorder_events")).toBe(true);
    expect(BATCH_CODE.test("文字型操作按钮带边框（H4 红线）")).toBe(false);
    expect(BATCH_CODE.test("色相一致（H22 / H18）")).toBe(false);
    expect(BATCH_CODE.test("为什么不做 S3 兼容")).toBe(false);
    expect(Q_MARKER.test("Q1=x")).toBe(true);
    expect(AMBIGUOUS_REF.test("设计文档 §2.2")).toBe(true);
    expect(DATE_MARKER.test("2026-12-01")).toBe(true);
    expect(VERSION_MARKER.test("v0.0.45")).toBe(true);
    expect(HISTORY_MARKER.test("此前实现")).toBe(true);
    expect(HISTORY_MARKER.test("当前规则")).toBe(false);
    const bad: Doc = {
      path: "docs/design/bad.md",
      text: "## 1. 旧\nQ1=x 2026-12-01 v0.0.45 此前 卡 8.2\n",
      lines: ["## 1. 旧", "Q1=x 2026-12-01 v0.0.45 此前 卡 8.2"],
    };
    expect(markerIssues(bad).length).toBeGreaterThan(2);
    const huge: Doc = {
      path: "docs/design/huge.md",
      text: Array.from({ length: 501 }, () => "x").join("\n"),
      lines: Array.from({ length: 501 }, () => "x"),
    };
    expect(lineCountOf(huge)).toBe(501);
  });
});
