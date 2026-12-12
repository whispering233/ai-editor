import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PACKAGES = join(REPO_ROOT, "packages");
const SELF = relative(PACKAGES, fileURLToPath(import.meta.url))
  .split(sep)
  .join("/");

const CODE_EXTENSIONS = /\.(?:ts|tsx|cts|mjs|js|css)$/;
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "client-dist", "release", ".deploy"]);

const HUMAN_MARKER = "<human>";

const COMMENT_DIRECTIVES = [
  "pi-lens-ignore:",
  "SAFETY:",
  "@ts-check",
  "@ts-expect-error",
  "@ts-ignore",
  "@ts-nocheck",
  "eslint-disable",
  "prettier-ignore",
  "@vitest-environment",
  "@__PURE__",
];

const BATCH_CODE =
  /卡\s?片?\s?\d{1,2}(?!\d)(?!\s?(?:px|行|个|高|宽|档))|卡\s?[A-Z]\d{1,2}(?!\d)|\bS\d{1,2}\.\d|\bG\d+\b|\bF\d+\b|\bT\d{1,2}\.\d|\b[BCUL]\d{1,2}(?:\.\d+)?\b|\bT\d{1,2}\b/;

const BATCH_CODE_EXEMPT_PREFIXES = ["db/src/migrations/"];

const DOCUMENTED_LABELS: { path: string; strip: RegExp }[] = [
  { path: "server/src/analysis/", strip: /\bL\d{1,2}(?:\.\d)?/g },
  { path: "server/src/test-support/http.ts", strip: /\bT0\b/g },
];

const BATCH_CODE_CONTRACT_DOC =
  /卡\s?片?\s?\d{1,2}(?!\d)(?!\s?(?:px|行|个|高|宽|档))|\bS\d{1,2}\.\d|\bG\d+\b|\bF\d+\b|\bT\d{1,2}\.\d/;

type SourceFile = { path: string; text: string };
type CommentRange = { pos: number; end: number };
type CommentBlock = { pos: number; text: string };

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

function appendFiles(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (isDirectory(full)) {
      if (!SKIPPED_DIRECTORIES.has(entry)) appendFiles(full, out);
      continue;
    }
    if (CODE_EXTENSIONS.test(entry)) out.push(full);
  }
}

function guardRoots(): string[] {
  const roots: string[] = [];
  for (const pkg of readdirSync(PACKAGES)) {
    for (const sub of ["src", "scripts"]) {
      const dir = join(PACKAGES, pkg, sub);
      if (isDirectory(dir)) roots.push(dir);
    }
    const viteConfig = join(PACKAGES, pkg, "vite.config.ts");
    if (isFile(viteConfig)) roots.push(viteConfig);
  }
  roots.push(join(REPO_ROOT, "scripts"));
  roots.push(join(REPO_ROOT, "eslint.config.js"));
  return roots;
}

function readTree(roots: string[]): SourceFile[] {
  const paths: string[] = [];
  for (const root of roots) {
    if (isDirectory(root)) appendFiles(root, paths);
    else if (isFile(root) && CODE_EXTENSIONS.test(root)) paths.push(root);
  }
  return paths.map((full) => ({
    path: relative(REPO_ROOT, full).split(sep).join("/"),
    text: readFileSync(full, "utf8"),
  }));
}

let codeFileCache: SourceFile[] | null = null;

function codeFiles(): SourceFile[] {
  codeFileCache ??= readTree(guardRoots());
  return codeFileCache;
}

let testFileCache: SourceFile[] | null = null;

function testFiles(): SourceFile[] {
  testFileCache ??= codeFiles().filter(
    (file) =>
      /^packages\/[^/]+\/src\/.+\.test\.tsx?$/.test(file.path) && file.path !== `packages/${SELF}`,
  );
  return testFileCache;
}

function packageRelative(path: string): string {
  return path.startsWith("packages/") ? path.slice("packages/".length) : path;
}

function sourceKind(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".js") || path.endsWith(".mjs")) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function cssCommentRanges(text: string): CommentRange[] {
  const ranges: CommentRange[] = [];
  let pos = 0;
  while (pos < text.length) {
    const open = text.indexOf("/*", pos);
    if (open < 0) break;
    const close = text.indexOf("*/", open + 2);
    const end = close < 0 ? text.length : close + 2;
    ranges.push({ pos: open, end });
    pos = end;
  }
  return ranges;
}

function commentRanges(path: string, text: string): CommentRange[] {
  if (path.endsWith(".css")) return cssCommentRanges(text);
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, sourceKind(path));
  const found = new Map<number, CommentRange>();
  const collect = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) found.set(range.pos, { pos: range.pos, end: range.end });
  };
  const visit = (node: ts.Node): void => {
    collect(ts.getLeadingCommentRanges(text, node.pos));
    collect(ts.getTrailingCommentRanges(text, node.end));
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);
  collect(ts.getLeadingCommentRanges(text, source.endOfFileToken.pos));
  return [...found.values()].sort((a, b) => a.pos - b.pos);
}

function commentBlocks(text: string, ranges: CommentRange[]): CommentBlock[] {
  const blocks: CommentBlock[] = [];
  let start = -1;
  let end = -1;
  for (const range of ranges) {
    if (start >= 0 && text.slice(end, range.pos).trim() === "") {
      end = range.end;
      continue;
    }
    if (start >= 0) blocks.push({ pos: start, text: text.slice(start, end) });
    start = range.pos;
    end = range.end;
  }
  if (start >= 0) blocks.push({ pos: start, text: text.slice(start, end) });
  return blocks;
}

function withoutCommentPrefix(line: string): string {
  return line.replace(/^\s*(?:\/{2,}|\/\*+|\*+\/?)/, "").trim();
}

function isWhitelistedBlock(block: string): boolean {
  const lines = block.split(/\r?\n/).map(withoutCommentPrefix);
  if (lines.some((line) => line.startsWith(HUMAN_MARKER))) return true;
  return COMMENT_DIRECTIVES.some((directive) => block.includes(directive));
}

function lineOf(text: string, pos: number): number {
  return text.slice(0, pos).split("\n").length;
}

function commentViolations(file: SourceFile): string[] {
  if (!file.text.includes("//") && !file.text.includes("/*")) return [];
  return commentBlocks(file.text, commentRanges(file.path, file.text))
    .filter((block) => !isWhitelistedBlock(block.text))
    .map((block) => `${file.path}:${lineOf(file.text, block.pos)}`);
}

function withoutDocumentedLabels(path: string, value: string): string {
  for (const { path: scope, strip } of DOCUMENTED_LABELS) {
    const inScope = scope.endsWith("/") ? path.startsWith(scope) : path === scope;
    if (inScope) return value.replace(strip, "");
  }
  return value;
}

function titleHits(path: string, text: string): number[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, sourceKind(path));
  const hits: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      const title = node.arguments[0];
      const titled = name === "it" || name === "test" || name === "describe";
      if (
        titled &&
        title !== undefined &&
        (ts.isStringLiteral(title) || ts.isNoSubstitutionTemplateLiteral(title))
      ) {
        if (BATCH_CODE.test(withoutDocumentedLabels(path, title.text))) {
          hits.push(source.getLineAndCharacterOfPosition(title.getStart(source)).line + 1);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

function batchCodeTitles(path: string, text: string): number[] {
  if (BATCH_CODE_EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))) return [];
  return titleHits(path, text);
}

function sampleFile(path: string, text: string): SourceFile {
  return { path, text };
}

describe("代码文件不得有注释（零容忍守卫）", () => {
  it("扫描面上的代码文件零注释（白名单块除外）", () => {
    const hits = codeFiles().flatMap(commentViolations);
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防路径写错导致静默全绿）", () => {
    const files = codeFiles();
    expect(files.length).toBeGreaterThan(500);
    expect(files.some((file) => file.path.startsWith("packages/server/src/"))).toBe(true);
    expect(files.some((file) => file.path.startsWith("packages/client/src/"))).toBe(true);
    expect(files.some((file) => file.path === "packages/desktop/scripts/pack.mjs")).toBe(true);
    expect(files.some((file) => file.path === "eslint.config.js")).toBe(true);
    expect(files.some((file) => file.path.endsWith("/vite.config.ts"))).toBe(true);
    expect(files.some((file) => file.path.endsWith("client/src/index.css"))).toBe(true);
  });

  it("规则自检：普通注释必被识别", () => {
    expect(
      commentViolations(
        sampleFile("packages/server/src/sample.ts", "// 普通行注释\nconst a = 1;\n"),
      ),
    ).toEqual(["packages/server/src/sample.ts:1"]);
    expect(
      commentViolations(
        sampleFile("packages/server/src/sample.ts", "const a = 1;\n\n/* 块注释 */\nconst b = 2;\n"),
      ),
    ).toEqual(["packages/server/src/sample.ts:3"]);
    expect(
      commentViolations(
        sampleFile(
          "packages/server/src/sample.ts",
          "export function f() {\n  {\n    /* 空块里唯一的注释 */\n  }\n}\n",
        ),
      ),
    ).toEqual(["packages/server/src/sample.ts:3"]);
    expect(
      commentViolations(
        sampleFile(
          "packages/client/src/sample.tsx",
          "export const A = () => <div>{/* JSX 注释 */}</div>;\n",
        ),
      ),
    ).toEqual(["packages/client/src/sample.tsx:1"]);
    expect(
      commentViolations(sampleFile("scripts/sample.mjs", "const a = 1;\n\n// 文件末尾的注释\n")),
    ).toEqual(["scripts/sample.mjs:3"]);
    expect(
      commentViolations(
        sampleFile("packages/client/src/sample.css", "a {\n  color: red;\n}\n/* 样式注释 */\n"),
      ),
    ).toEqual(["packages/client/src/sample.css:4"]);
  });

  it("规则自检：<human> 块整块放行", () => {
    expect(
      commentViolations(
        sampleFile(
          "packages/server/src/sample.ts",
          "// <human> 作者要求保留的说明\nconst a = 1;\n",
        ),
      ),
    ).toEqual([]);
    expect(
      commentViolations(
        sampleFile(
          "packages/server/src/sample.ts",
          "/*\n * <human> 作者要求保留的说明\n */\nconst a = 1;\n",
        ),
      ),
    ).toEqual([]);
  });

  it("规则自检：SAFETY: 多行块整块放行，紧邻的下一个块仍红", () => {
    expect(
      commentViolations(
        sampleFile(
          "packages/server/src/sample.ts",
          "// SAFETY: 无投影 select() 返回全列，widen 与行映射器假设一致\nconst a = 1;\n",
        ),
      ),
    ).toEqual([]);
    expect(
      commentViolations(
        sampleFile(
          "packages/server/src/sample.ts",
          "/*\n * SAFETY: c.req.raw 是标准 Request\n * 缺 on 时整段跳过\n */\nconst a = 1;\n",
        ),
      ),
    ).toEqual([]);
    expect(
      commentViolations(
        sampleFile(
          "packages/server/src/sample.ts",
          "// SAFETY: 放行块\n\nconst a = 1;\n\n// 普通注释块\n",
        ),
      ),
    ).toEqual(["packages/server/src/sample.ts:5"]);
    expect(
      commentViolations(
        sampleFile(
          "packages/db/src/sample.ts",
          "// pi-lens-ignore: sql-injection\nconst s = `SELECT ${t}`;\n",
        ),
      ),
    ).toEqual([]);
  });

  it("规则自检：字符串、模板与正则里的 // 不算注释", () => {
    expect(
      commentViolations(sampleFile("packages/server/src/sample.ts", 'const u = "https://x/y";\n')),
    ).toEqual([]);
    expect(
      commentViolations(sampleFile("packages/server/src/sample.ts", "const s = `a//b`;\n")),
    ).toEqual([]);
    expect(
      commentViolations(sampleFile("packages/server/src/sample.ts", "const t = `${a}//${b}`;\n")),
    ).toEqual([]);
    expect(
      commentViolations(
        sampleFile("packages/server/src/sample.ts", "const r = /\\/\\*x\\*\\//;\n"),
      ),
    ).toEqual([]);
    expect(
      commentViolations(
        sampleFile("packages/server/src/sample.ts", 'const q = "/* 不是注释 */";\n'),
      ),
    ).toEqual([]);
  });

  it("规则自检：shebang 不算注释", () => {
    expect(
      commentViolations(sampleFile("scripts/sample.mjs", "#!/usr/bin/env node\nconst a = 1;\n")),
    ).toEqual([]);
    expect(
      commentViolations(
        sampleFile("scripts/sample.mjs", "#!/usr/bin/env node\n// 注释仍在扫描面内\n"),
      ),
    ).toEqual(["scripts/sample.mjs:2"]);
  });
});

describe("测试用例标题不写批次代号", () => {
  it("packages/*/src 的测试标题里不得出现批次代号", () => {
    const hits = testFiles().flatMap((file) =>
      batchCodeTitles(packageRelative(file.path), file.text).map((line) => `${file.path}:${line}`),
    );
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防路径写错导致静默全绿）", () => {
    const files = testFiles();
    expect(files.length).toBeGreaterThan(200);
    expect(files.some((file) => file.path.startsWith("packages/server/src/"))).toBe(true);
    expect(files.some((file) => file.path.startsWith("packages/client/src/"))).toBe(true);
    expect(files.some((file) => file.path.endsWith(".test.tsx"))).toBe(true);
  });

  it(`守卫自身被排除（SELF = ${SELF}）`, () => {
    expect(SELF).toBe("client/src/comment-ledger.test.ts");
    expect(testFiles().some((file) => file.path === `packages/${SELF}`)).toBe(false);
  });

  it("规则自检：卡号 / 阶段号 / 类型号命中，`卡 116` 与迁移头代号放行", () => {
    expect(
      titleHits("server/src/routes/delta.test.ts", 'it("变更目标仅实体类型（卡 8.2 收紧）");'),
    ).toEqual([1]);
    expect(
      titleHits("server/src/routes/delta.test.ts", 'it("契约（S6.6）：提案落库前重校验");'),
    ).toEqual([1]);
    expect(titleHits("server/src/routes/delta.test.ts", 'it("级联范围（T7.1 定稿）");')).toEqual([
      1,
    ]);
    expect(
      titleHits("server/src/routes/delta.test.ts", 'it("分组号（G2）与功能号（F9）已删");'),
    ).toEqual([1]);
    expect(
      titleHits(
        "client/src/lib/outline-canvas-layout.test.ts",
        'it("间距（全短行 92、含高卡 116）");',
      ),
    ).toEqual([]);
    expect(
      titleHits("client/src/lib/outline-canvas-layout.test.ts", 'it("卡片 12px 圆角");'),
    ).toEqual([]);
    expect(
      titleHits(
        "db/src/queries/entity.test.ts",
        'it("文字按钮带边框（H4 红线）、色相一致（H22）、不做 S3 兼容");',
      ),
    ).toEqual([]);
    expect(titleHits("db/src/queries/entity.test.ts", 'const key = "卡 8.2";')).toEqual([]);
    expect(titleHits("db/src/queries/entity.test.ts", 'expect("卡 8.2").toBeTruthy();')).toEqual(
      [],
    );
  });

  it("规则自检：批次分组字母号命中（`卡 C1` / `C2` / `B2.4` / `U8` / `L2` / `T3`）", () => {
    expect(
      titleHits("desktop/src/main.test.ts", 'it("关窗拦截（卡 C1）：退出必须经 flush 通道");'),
    ).toEqual([1]);
    expect(
      titleHits("client/src/App.test.ts", 'it("右栏临时收起（C2 章历史抽屉）：瞬态");'),
    ).toEqual([1]);
    expect(
      titleHits("client/src/lib/api.test.ts", 'it("===== 备份管理（B2.4 + B2.6） =====");'),
    ).toEqual([1]);
    expect(
      titleHits(
        "client/src/pages/EntityList.test.tsx",
        'it("关联 tab（U8）：不参与四类实体逻辑");',
      ),
    ).toEqual([1]);
    expect(
      titleHits("client/src/lib/panel-shortcuts.test.ts", 'it("整栏快捷键（卡 L2）：切左栏");'),
    ).toEqual([1]);
    expect(
      titleHits("client/src/components/ui/page-header.test.tsx", 'it("页头壳（T2）：唯一实现");'),
    ).toEqual([1]);
    expect(titleHits("client/src/lib/backup.test.ts", 'it("卡片 B216px 宽");')).toEqual([]);
  });

  it("规则自检：文档已定义的规则号按路径精确剥离，同路径的真批次号仍红", () => {
    expect(
      titleHits("server/src/analysis/tokenize.test.ts", 'it("L3 单字丢 → L4 纯数字丢");'),
    ).toEqual([]);
    expect(
      titleHits(
        "server/src/analysis/tokenize.test.ts",
        'it("L2.1 / L2.2：用户显式名单压过内置规则");',
      ),
    ).toEqual([]);
    expect(
      titleHits("server/src/analysis/tokenize.test.ts", 'it("L3 单字丢（卡 8.2 收紧）");'),
    ).toEqual([1]);
    expect(
      titleHits("client/src/lib/tokenize.test.ts", 'it("L2.1：用户显式名单压过内置规则");'),
    ).toEqual([1]);
    expect(
      titleHits("server/src/test-support/http.ts", 'it("`T0` 是各用例写 created_at 的固定时刻");'),
    ).toEqual([]);
    expect(
      titleHits("server/src/test-support/http.ts", 'it("`T0` 是固定时刻（S9.9 已改）");'),
    ).toEqual([1]);
    expect(titleHits("server/src/test-support/other.test.ts", 'it("`T0` 是固定时刻");')).toEqual([
      1,
    ]);
    expect(
      batchCodeTitles("db/src/migrations/003_timepoint.test.ts", 'it("时间标签（G2）");'),
    ).toEqual([]);
    expect(batchCodeTitles("db/src/queries/entity.test.ts", 'it("时间标签（G2）");')).toEqual([1]);
  });

  it("规则自检：模板字面量标题同样在扫描面内", () => {
    expect(titleHits("client/src/lib/x.test.ts", "describe(`批量重排（G2）`, () => {});")).toEqual([
      1,
    ]);
  });
});

describe("合同文档不写批次代号（文档侧守卫）", () => {
  const DOC_ROOTS = ["api", "db", "ui", "design"].map((name) => join(REPO_ROOT, "docs", name));

  function docFiles(): { path: string; text: string }[] {
    const out: { path: string; text: string }[] = [];
    for (const root of DOC_ROOTS) {
      for (const entry of readdirSync(root)) {
        if (!entry.endsWith(".md")) continue;
        const full = join(root, entry);
        if (!statSync(full).isFile()) continue;
        out.push({
          path: relative(REPO_ROOT, full).split(sep).join("/"),
          text: readFileSync(full, "utf8"),
        });
      }
    }
    return out;
  }

  it("合同文档不得出现批次代号", () => {
    const hits = docFiles().flatMap((file) =>
      file.text
        .split(/\r?\n/)
        .map((line, index) => ({ line, no: index + 1 }))
        .filter(({ line }) => BATCH_CODE_CONTRACT_DOC.test(line))
        .map(({ line, no }) => `${file.path}:L${no}  ${line.trim().slice(0, 80)}`),
    );
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防路径写错导致静默全绿）", () => {
    const files = docFiles();
    expect(files.length).toBeGreaterThan(15);
    expect(files.some((file) => file.path.startsWith("docs/api/"))).toBe(true);
    expect(files.some((file) => file.path.endsWith("docs/ui/DESIGN.md"))).toBe(true);
  });

  it("规则自检：命中四种代号，放过 H4 / H22 / Amazon S3", () => {
    expect(BATCH_CODE_CONTRACT_DOC.test("`time_label` 字段已移除（G2）")).toBe(true);
    expect(BATCH_CODE_CONTRACT_DOC.test("（卡 8.2 oracle 登记）")).toBe(true);
    expect(BATCH_CODE_CONTRACT_DOC.test("（卡片 5.4 / 5.5）")).toBe(true);
    expect(BATCH_CODE_CONTRACT_DOC.test("与 S13.3 分层一致")).toBe(true);
    expect(BATCH_CODE_CONTRACT_DOC.test("取代 F9 的 propose_reorder_events")).toBe(true);
    expect(BATCH_CODE_CONTRACT_DOC.test("文字型操作按钮带边框（H4 红线）")).toBe(false);
    expect(BATCH_CODE_CONTRACT_DOC.test("色相一致（H22 / H18）")).toBe(false);
    expect(BATCH_CODE_CONTRACT_DOC.test("为什么不做 S3 兼容")).toBe(false);
  });
});
