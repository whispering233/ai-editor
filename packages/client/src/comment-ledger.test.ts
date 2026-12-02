// 注释守卫：代码注释里不得写行号引用（`第 N 行` / `file.ts:123` / `L123`）。
//
// 为什么：行号随任何一次重构漂移，且**不会报错**——项目已实证「3/3 全烂」，最终变成
// 指错的死引用（曾经的 9 条都指向已删除的 `doc/api/endpoints.md`）。要指路就写函数名、
// 文件名或文档章节名。`AGENTS.md` 早已把这条写成纪律，本文件把它变成可执行断言。
//
// 扫描面 = `packages/*/src`（排除 `*.test.ts(x)` 与本文件自身）。只扫**注释文本**
// （行首 `//` / `*` / `/*`，或行内 `//` 之后那段），不碰字符串与代码——否则夹具、
// URL、`index.css:7` 这类非注释串会误伤。
//
// 文档侧两个扫描面：
// - `docs/design/backlog.md`：它是唯一大量写 `file:line` 的文档（实测命中率 0/8），禁行号引用。
// - 合同文档（`docs/api` / `docs/db` / `docs/ui` / `docs/design`，`backlog.md` 除外）：禁批次代号
//   （`卡 8.2` / `S13.3` / `G2` / `F9`）——这些编号指向的卡随批次结束被删、编号还会复位，
//   读者不可回溯（2026-12 实测残留 22 处，而旧登记写着「已清掉」）。要指路就写节名 / 函数名。
//   注意不能一刀切禁单字母+数字：`H4` 是规则名、`H22` 是色相、`S3` 是 Amazon S3。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PACKAGES = join(REPO_ROOT, "packages");
const SELF = relative(PACKAGES, fileURLToPath(import.meta.url)).split(sep).join("/");

/** 行号式引用：`第 12 行` / `file.ts:12` / `L123` / `§538`（旧 DESIGN 行号镜像——三位数节号只可能是行号，
 * 真节号是两位数，如 `10-data-model.md` 的 `§14`） */
const LINE_REF = /第\s*\d+\s*行|\.(?:ts|tsx|cts|mjs|css|md):\d+|\bL\d{3}\b|§\d{3}/;

/** 批次代号：`卡 8.2` / `卡片 5.4` / `S13.3` / `G2` / `F9`。要求带点号或字母前缀，避免误伤 `H4` / `H22` / Amazon `S3` */
const BATCH_CODE = /卡\s?片?\s?\d|\bS\d{1,2}\.\d|\bG\d+\b|\bF\d+\b/;

function commentText(line: string): string | null {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
    return trimmed;
  }
  const inline = line.indexOf("//");
  return inline < 0 ? null : line.slice(inline);
}

function sourceFiles(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const pkg of readdirSync(PACKAGES)) {
    const srcDir = join(PACKAGES, pkg, "src");
    let isDir = false;
    try {
      isDir = statSync(srcDir).isDirectory();
    } catch {
      continue;
    }
    if (!isDir) continue;
    walk(srcDir, out);
  }
  return out;
}

function walk(dir: string, out: { path: string; text: string }[]): void {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === "dist") continue;
      walk(full, out);
      continue;
    }
    if (!/\.(?:ts|tsx|cts)$/.test(entry)) continue;
    if (/\.test\.(?:ts|tsx)$/.test(entry)) continue;
    const path = relative(PACKAGES, full).split(sep).join("/");
    if (path === SELF) continue;
    out.push({ path, text: readFileSync(full, "utf8") });
  }
}

function hitsIn(text: string): number[] {
  return text
    .split(/\r?\n/)
    .map((line, index) => ({ line: commentText(line), no: index + 1 }))
    .filter(({ line }) => line !== null && LINE_REF.test(line))
    .map(({ no }) => no);
}

describe("注释不写行号引用（源码守卫）", () => {
  it("packages/*/src 的注释里不得出现行号式引用", () => {
    const hits = sourceFiles()
      .map((file) => ({ path: file.path, lines: hitsIn(file.text) }))
      .filter(({ lines }) => lines.length > 0)
      .map(({ path, lines }) => `packages/${path}:L${lines.join(",")}`);
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防路径写错导致静默全绿）", () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(200);
    expect(files.some((file) => file.path.startsWith("server/src/"))).toBe(true);
    expect(files.some((file) => file.path.startsWith("client/src/"))).toBe(true);
  });

  it("规则自检：命中注释里的四种写法，放过字符串与非注释", () => {
    expect(hitsIn("// 契约见「大纲操作」L514-656")).toEqual([1]);
    expect(hitsIn(" * 定义在 client/src/lib/api.ts:252 附近")).toEqual([1]);
    expect(hitsIn("// 参见第 42 行")).toEqual([1]);
    expect(hitsIn("// 契约见 DESIGN.md §538")).toEqual([1]);
    expect(hitsIn('const key = "ai-editor:analysis";')).toEqual([]);
    // 字符串里的 `//` 之后若含行号样式仍会命中——有意的保守口径（宁可要求改措辞）
    expect(hitsIn('const url = "https://example.com/a.ts:1";')).toEqual([1]);
    expect(hitsIn("// 契约见 docs/api/60-api-outline.md「大纲操作」")).toEqual([]);
    expect(hitsIn("// 见 10-data-model.md §14 不变式 3")).toEqual([]);
  });

  it(`守卫自身被排除（SELF = ${SELF}）`, () => {
    expect(SELF).toBe("client/src/comment-ledger.test.ts");
  });
});

describe("backlog 不写行号引用（文档侧守卫）", () => {
  const BACKLOG = join(REPO_ROOT, "docs", "design", "backlog.md");

  it("docs/design/backlog.md 不得出现 file:line / 第N行 / L###", () => {
    const text = readFileSync(BACKLOG, "utf8");
    const hits = text
      .split(/\r?\n/)
      .map((line, index) => ({ line, no: index + 1 }))
      .filter(({ line }) => LINE_REF.test(line))
      .map(({ line, no }) => `L${no}: ${line.trim().slice(0, 80)}`);
    expect(hits).toEqual([]);
  });

  it("规则自检：文档里的 file:line 会被命中", () => {
    expect(LINE_REF.test("`EntityDetail.tsx:293` 把错误塞进 saveError")).toBe(true);
    expect(LINE_REF.test("`Outline.tsx` 的右键菜单装配")).toBe(false);
  });
});

describe("合同文档不写批次代号（文档侧守卫）", () => {
  const DOC_ROOTS = ["api", "db", "ui", "design"].map((name) => join(REPO_ROOT, "docs", name));

  /** `docs/{api,db,ui,design}` 下的 md；`backlog.md` 例外（它是登记来源，必须保留代号） */
  function docFiles(): { path: string; text: string }[] {
    const out: { path: string; text: string }[] = [];
    for (const root of DOC_ROOTS) {
      for (const entry of readdirSync(root)) {
        if (!entry.endsWith(".md")) continue;
        if (root.endsWith("design") && entry === "backlog.md") continue;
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

  it("合同文档不得出现 `卡 N` / `S<n>.<m>` / `G<n>` / `F<n>`", () => {
    const hits = docFiles().flatMap((file) =>
      file.text
        .split(/\r?\n/)
        .map((line, index) => ({ line, no: index + 1 }))
        .filter(({ line }) => BATCH_CODE.test(line))
        .map(({ line, no }) => `${file.path}:L${no}  ${line.trim().slice(0, 80)}`),
    );
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防路径写错导致静默全绿）", () => {
    const files = docFiles();
    expect(files.length).toBeGreaterThan(15);
    expect(files.some((file) => file.path.startsWith("docs/api/"))).toBe(true);
    expect(files.some((file) => file.path.endsWith("docs/ui/DESIGN.md"))).toBe(true);
    expect(files.some((file) => file.path.endsWith("backlog.md"))).toBe(false);
  });

  it("规则自检：命中四种代号，放过 H4 / H22 / Amazon S3", () => {
    expect(BATCH_CODE.test("`time_label` 字段已移除（G2）")).toBe(true);
    expect(BATCH_CODE.test("（卡 8.2 oracle 登记）")).toBe(true);
    expect(BATCH_CODE.test("（卡片 5.4 / 5.5）")).toBe(true);
    expect(BATCH_CODE.test("与 S13.3 分层一致")).toBe(true);
    expect(BATCH_CODE.test("取代 F9 的 propose_reorder_events")).toBe(true);
    expect(BATCH_CODE.test("文字型操作按钮带边框（H4 红线）")).toBe(false);
    expect(BATCH_CODE.test("色相一致（H22 / H18）")).toBe(false);
    expect(BATCH_CODE.test("为什么不做 S3 兼容")).toBe(false);
  });
});
