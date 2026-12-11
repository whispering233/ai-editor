// 注释守卫：代码注释里不得写行号引用（`第 N 行` / `file.ts:123` / `L123`）。
//
// 为什么：行号随任何一次重构漂移，且**不会报错**——项目已实证「3/3 全烂」，最终变成
// 指错的死引用（曾经的 9 条都指向已删除的 `doc/api/endpoints.md`）。要指路就写函数名、
// 文件名或文档章节名。`AGENTS.md` 早已把这条写成纪律，本文件把它变成可执行断言。
//
// 扫描面 = `packages/*/src`（排除 `*.test.ts(x)` 与本文件自身）。只扫**注释文本**，不碰
// 代码——否则夹具、URL、`index.css:7` 这类非注释串会误伤。注释形态靠**有状态扫描**识别
// （`commentLines`）：行首 `//` / `*` / `/*`、行内 `//`、块注释的续行、JSX 的 `{/* … */}`。
// 按行首前缀认注释会整类漏掉后两种（实测漏 36 处，守卫因此假绿）。
//
// 批次代号两侧都禁（`AGENTS.md`「代码注释不写行号引用」同一条纪律）：
// - 合同文档（`docs/api` / `docs/db` / `docs/ui` / `docs/design`）：编号指向的卡随批次结束
//   被删、编号还会复位，读者不可回溯（2026-12 实测残留 22 处，而旧登记写着「已清掉」）。
// - 生产源码注释（本文件同一套正则）：同一问题，2026-12 实测 578 处 / 158 文件。
// 要指路就写节名 / 函数名。注意不能一刀切禁单字母+数字：`H4` 是规则名、`H22` 是色相、
// `S3` 是 Amazon S3；`packages/*/src/migrations/` 头注释里的 schema 时代代号（如 `G2`）
// 属版本兼容语义，按 provenance 放行。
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

/** 批次代号：卡号（`卡 8` / `卡片 5.4` / `卡 C1`）、阶段号（`S6.6`）、功能号（`F9`）、分组号
 * （`G2`）、类型号（`T7.1`）、批次分组字母号（`C2` / `B2.4` / `U8` / `L2` / `T3`）。要求带点号或
 * 字母前缀，避免误伤 `H4` / `H22` / Amazon `S3`；`卡 <数字>` 后接尺寸单位或三位以上数字是
 * UI 卡片尺寸（如「含高卡 116」），放行。 */
const BATCH_CODE =
  /卡\s?片?\s?\d{1,2}(?!\d)(?!\s?(?:px|行|个|高|宽|档))|卡\s?[A-Z]\d{1,2}(?!\d)|\bS\d{1,2}\.\d|\bG\d+\b|\bF\d+\b|\bT\d{1,2}\.\d|\b[BCUL]\d{1,2}(?:\.\d+)?\b|\bT\d{1,2}\b/;

/** 整文件放行：迁移头注释里的 schema 时代代号属版本兼容语义（provenance，不随卡删除） */
const BATCH_CODE_EXEMPT_PREFIXES = ["db/src/migrations/"];

/** 精确剥离：这些路径里与代号同形的记号是**文档已定义的规则号 / 导出常量名**，不是批次号。
 * 只把记号从行文本里抹掉再测，不整文件放行——同文件里真批次号照样该红。 */
const DOCUMENTED_LABELS: { path: string; strip: RegExp }[] = [
  // 清洗管线规则号（`L1` / `L2.1`–`L2.4` / `L3`–`L7`）逐行定义在 docs/design/80-text-analysis.md §3.3
  { path: "server/src/analysis/", strip: /\bL\d{1,2}(?:\.\d)?/g },
  // `T0` 是 test-support/http.ts 导出的测试基准时刻常量名
  { path: "server/src/test-support/http.ts", strip: /\bT0\b/g },
];

/** 批次代号（合同文档侧）：仍是取首的本族口径。扩族（`卡 C1` / `[BCUL]` / `T<n>`）只作用于
 * 源码侧——文档里还有同类残留（如 docs/api/error-code.md 的 `B2.6`），扩过来会立刻变红，
 * 而清文档不属本卡；文档侧扩族要连带改文档。 */
const BATCH_CODE_CONTRACT_DOC =
  /卡\s?片?\s?\d{1,2}(?!\d)(?!\s?(?:px|行|个|高|宽|档))|\bS\d{1,2}\.\d|\bG\d+\b|\bF\d+\b|\bT\d{1,2}\.\d/;

/** 注释文本按行切出（有状态扫描）：下标 = 行号 - 1，无注释的行是空串。
 * 块注释跨行跟踪（JSX 里花括号包起来的写法同属块注释），续行整行都算注释文本。 */
function commentLines(text: string): string[] {
  const comments: string[] = [];
  let inBlock = false;
  for (const line of text.split(/\r?\n/)) {
    const segments: string[] = [];
    let pos = 0;
    while (pos < line.length) {
      if (inBlock) {
        const close = line.indexOf("*/", pos);
        if (close < 0) {
          segments.push(line.slice(pos));
          break;
        }
        segments.push(line.slice(pos, close + 2));
        inBlock = false;
        pos = close + 2;
        continue;
      }
      const lineStart = line.indexOf("//", pos);
      const blockStart = line.indexOf("/*", pos);
      if (lineStart < 0 && blockStart < 0) break;
      if (blockStart < 0 || (lineStart >= 0 && lineStart < blockStart)) {
        segments.push(line.slice(lineStart));
        break;
      }
      const close = line.indexOf("*/", blockStart + 2);
      if (close < 0) {
        segments.push(line.slice(blockStart));
        inBlock = true;
        break;
      }
      segments.push(line.slice(blockStart, close + 2));
      pos = close + 2;
    }
    comments.push(segments.join(" "));
  }
  return comments;
}

/** 有注释的行（行号 + 注释文本），代码与字符串不在内 */
function commentedLines(text: string): { line: string; no: number }[] {
  return commentLines(text)
    .map((line, index) => ({ line, no: index + 1 }))
    .filter(({ line }) => line !== "");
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
  return commentedLines(text)
    .filter(({ line }) => LINE_REF.test(line))
    .map(({ no }) => no);
}

/** 抹掉本路径下文档已定义的规则号 / 常量名（见 `DOCUMENTED_LABELS`） */
function withoutDocumentedLabels(path: string, line: string): string {
  for (const { path: scope, strip } of DOCUMENTED_LABELS) {
    const inScope = scope.endsWith("/") ? path.startsWith(scope) : path === scope;
    if (inScope) return line.replace(strip, "");
  }
  return line;
}

/** 批次代号命中行号；`path` 进放行清单时一律 0（迁移目录的 provenance） */
function batchCodeHits(path: string, text: string): number[] {
  if (BATCH_CODE_EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))) return [];
  return commentedLines(text)
    .map(({ line, no }) => ({ line: withoutDocumentedLabels(path, line), no }))
    .filter(({ line }) => BATCH_CODE.test(line))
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
    expect(hitsIn("/**\n * 定义在 client/src/lib/api.ts:252 附近\n */")).toEqual([2]);
    expect(hitsIn("// 参见第 42 行")).toEqual([1]);
    expect(hitsIn("// 契约见 DESIGN.md §538")).toEqual([1]);
    expect(hitsIn('const key = "ai-editor:analysis";')).toEqual([]);
    // 字符串里的 `//` 之后若含行号样式仍会命中——有意的保守口径（宁可要求改措辞）
    expect(hitsIn('const url = "https://example.com/a.ts:1";')).toEqual([1]);
    expect(hitsIn("// 契约见 docs/api/60-api-outline.md「大纲操作」")).toEqual([]);
    expect(hitsIn("// 见 10-data-model.md §14 不变式 3")).toEqual([]);
  });

  it("规则自检：JSX 注释与块注释续行同样在扫描面内", () => {
    // JSX 注释：行首是 `{/*`，按前缀认注释会整行漏掉
    expect(hitsIn("  {/* 状态预览区块（见 config.ts:12） */}")).toEqual([1]);
    // 块注释续行：续行没有任何注释前缀
    expect(hitsIn("/**\n * 契约见 config.ts:12\n */")).toEqual([2]);
    expect(hitsIn("/*\n   依赖见 api.ts:7\n   （两行以上） */")).toEqual([2]);
    // 块注释结束后同一行的代码重新回到代码面
    expect(hitsIn("/* 见 api.ts:7 */ const x = 1;")).toEqual([1]);
    expect(hitsIn("/* 说明 */ const url = \"https://example.com\";")).toEqual([]);
  });

  it(`守卫自身被排除（SELF = ${SELF}）`, () => {
    expect(SELF).toBe("client/src/comment-ledger.test.ts");
  });
});

describe("源码注释不写批次代号（源码侧守卫）", () => {
  it("packages/*/src 的生产源码注释里不得出现卡号 / 阶段号 / 功能号 / 分组号 / 类型号", () => {
    const hits = sourceFiles().flatMap((file) =>
      batchCodeHits(file.path, file.text).map((no) => `packages/${file.path}:L${no}`),
    );
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防路径写错导致静默全绿）", () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(200);
    expect(files.some((file) => file.path.startsWith("db/src/queries/"))).toBe(true);
    expect(files.some((file) => file.path.startsWith("db/src/migrations/"))).toBe(true);
  });

  it("规则自检：卡号 / 阶段号 / 类型号命中，`卡 116` 与迁移头代号放行", () => {
    expect(batchCodeHits("server/src/routes/delta.ts", "// 变更目标仅实体类型（卡 8.2 收紧）")).toEqual([1]);
    expect(batchCodeHits("server/src/routes/delta.ts", "// 契约（S6.6）：提案落库前重校验")).toEqual([1]);
    expect(batchCodeHits("server/src/routes/delta.ts", "// 级联范围（T7.1 定稿）")).toEqual([1]);
    expect(batchCodeHits("server/src/routes/delta.ts", "// 分组号（G2）与功能号（F9）已删")).toEqual([1]);
    // UI 卡片尺寸不是任务卡：三位数 + 尺寸单位都放行
    expect(batchCodeHits("client/src/lib/outline-canvas-layout.ts", "// 间距（全短行 92、含高卡 116）")).toEqual([]);
    expect(batchCodeHits("client/src/lib/outline-canvas-layout.ts", "// 卡片 12px 圆角")).toEqual([]);
    // 迁移头注释里的 schema 时代代号属版本兼容语义（provenance）
    const migrationHead = "// G2 起时间标签从事件剥离为独立 timepoint 实体";
    expect(batchCodeHits("db/src/migrations/003_timepoint.ts", migrationHead)).toEqual([]);
    expect(batchCodeHits("db/src/queries/entity.ts", migrationHead)).toEqual([1]);
    // 单字母+数字不是代号：规则名 / 色相 / Amazon S3
    expect(batchCodeHits("client/src/lib/timeline.ts", "// 文字按钮带边框（H4 红线）、色相一致（H22）、不做 S3 兼容")).toEqual([]);
    // 代码与字符串不算注释
    expect(batchCodeHits("client/src/lib/timeline.ts", "const key = \"卡 8.2\";")).toEqual([]);
  });

  it("规则自检：五类放行不破（H4 / H22 / S3 / `卡 116` / 迁移头代号）", () => {
    expect(batchCodeHits("client/src/lib/timeline.ts", "// 文字型操作按钮带边框（H4 红线）")).toEqual([]);
    expect(batchCodeHits("client/src/lib/timeline.ts", "// 色相一致（H22 / H18）")).toEqual([]);
    expect(batchCodeHits("client/src/lib/timeline.ts", "// 为什么不做 S3 兼容")).toEqual([]);
    expect(batchCodeHits("client/src/lib/outline-canvas-layout.ts", "// 间距（全短行 92、含高卡 116）")).toEqual([]);
    // 迁移头注释的 schema 时代代号：同一句在别的目录仍是批次号
    expect(batchCodeHits("db/src/migrations/006_x.ts", "// G2 起时间标签从事件剥离")).toEqual([]);
    expect(batchCodeHits("db/src/queries/entity.ts", "// G2 起时间标签从事件剥离")).toEqual([1]);
  });

  it("规则自检：JSX 注释与块注释续行里的代号同样命中", () => {
    expect(batchCodeHits("client/src/components/AppShell.tsx", "  {/* 专注模式（卡 13.4）：只渲染中栏 */}")).toEqual([1]);
    expect(batchCodeHits("client/src/components/AppShell.tsx", "/**\n * 与 S13.3 分层一致\n */")).toEqual([2]);
    expect(batchCodeHits("client/src/pages/OutlineDetail.tsx", "/* S13.2 设为阅读进度，\n  与 S13.1 语义一致 */")).toEqual([1, 2]);
  });

  it("规则自检：批次分组字母号命中（`卡 C1` / `C2` / `B2.4` / `U8` / `L2` / `T3`）", () => {
    expect(batchCodeHits("desktop/src/main.ts", "// 关窗拦截（卡 C1）：退出必须经 flush 通道")).toEqual([1]);
    expect(batchCodeHits("client/src/components/AppShell.tsx", "// 右栏临时收起（C2 章历史抽屉）：瞬态")).toEqual([1]);
    expect(batchCodeHits("client/src/lib/api.ts", "// ===== 备份管理（B2.4 + B2.6） =====")).toEqual([1]);
    expect(batchCodeHits("client/src/pages/EntityList.tsx", "/** 关联 tab（U8）：不参与四类实体逻辑 */")).toEqual([1]);
    expect(batchCodeHits("client/src/lib/panel-shortcuts.ts", "// 整栏快捷键（卡 L2）：切左栏")).toEqual([1]);
    expect(batchCodeHits("client/src/components/ui/page-header.tsx", "// 页头壳（T2）：唯一实现")).toEqual([1]);
    expect(batchCodeHits("client/src/lib/entity-list.ts", "// 参考资料 tab（T3）已独立")).toEqual([1]);
    // 三位数不因新族被误伤（`B2` 段不吞 `B216` 这类尺寸）
    expect(batchCodeHits("client/src/lib/backup.ts", "// 卡片 B216px 宽")).toEqual([]);
  });

  it("规则自检：文档已定义的规则号按路径精确剥离，同文件的真批次号仍红", () => {
    // 清洗管线规则号（docs/design/80-text-analysis.md §3.3 的 L1–L7）不是批次号
    expect(batchCodeHits("server/src/analysis/tokenize.ts", "// L3 单字丢 → L4 纯数字丢 → L5 停用词整词丢")).toEqual([]);
    expect(batchCodeHits("server/src/analysis/tokenize.ts", "// L2.1 / L2.2：用户显式名单压过内置规则")).toEqual([]);
    // …但同一文件里混进的真批次号照样命中（不整目录放行）
    expect(batchCodeHits("server/src/analysis/tokenize.ts", "// L3 单字丢（卡 8.2 收紧）")).toEqual([1]);
    // 剥离只在分析目录内生效
    expect(batchCodeHits("client/src/lib/tokenize.ts", "// L2.1：用户显式名单压过内置规则")).toEqual([1]);
    // `T0` 是 test-support/http.ts 的导出常量名（精确到文件）
    expect(batchCodeHits("server/src/test-support/http.ts", "// `T0` 是各用例写 created_at 的固定时刻")).toEqual([]);
    expect(batchCodeHits("server/src/test-support/http.ts", "// `T0` 是固定时刻（S9.9 已改）")).toEqual([1]);
    expect(batchCodeHits("server/src/test-support/other.ts", "// `T0` 是固定时刻")).toEqual([1]);
  });
});

/** 契约文档索引：锚点 = 标题 + 加粗段 + 反引号记号（指针既写「§Layout」这类节，也写「§relations-view」这类不占 heading 的具名记号）。 */
const DOC_DIRS = ["api", "db", "design", "ui", "research"];
type DocEntry = { headings: string[]; anchors: string[]; text: string };
let docIndexCache: Map<string, DocEntry> | null = null;

function docIndex(): Map<string, DocEntry> {
  if (docIndexCache) return docIndexCache;
  const index = new Map<string, DocEntry>();
  docIndexCache = index;
  for (const dir of DOC_DIRS) {
    const root = join(REPO_ROOT, "docs", dir);
    for (const entry of readdirSync(root)) {
      const full = join(root, entry);
      if (!entry.endsWith(".md") || !statSync(full).isFile()) continue;
      const text = readFileSync(full, "utf8");
      const headings = text
        .split(/\r?\n/)
        .filter((line) => /^#{1,6}\s/.test(line))
        .map((line) => line.replace(/^#{1,6}\s+/, "").trim());
      const anchors = new Set(headings.map(stripMarkdown));
      for (const m of text.matchAll(/\*\*([^*\n]{1,60})\*\*/g)) anchors.add(stripMarkdown(m[1]));
      for (const m of text.matchAll(/`([^`\n]{1,60})`/g)) anchors.add(m[1].trim());
      index.set(`docs/${dir}/${entry}`, { headings, anchors: [...anchors], text: stripMarkdown(text) });
    }
  }
  return index;
}

/** 抹掉 markdown 噪声：指针里的标题是**展示用措辞**，正文里那份可能带反引号 / 加粗 / 引号 */
function stripMarkdown(text: string): string {
  return text.replace(/[`*_「」]/g, "").replace(/[ \t]+/g, " ");
}

const POINTER_DOC = /docs\/[\w-]+\/[\w.-]+\.md/g;
/** 节标记：`§<节号或具名记号>` / `「具名记号」`（终止符含空白、中文标点、路径分隔符与 `§` 自身）。 */
const POINTER_SECTION = /§\s*([^\s，。；、）)「」【】`（：/–~§-]+)|「([^」]{1,60})」/g;
/** 标准指针前缀 = `见 docs/xx.md`：只有带「见」的才校验小节解析（存量 `契约 = docs/api/x.md「…」` 的措辞常是展示用语），裸路径存在性仍对**所有** `docs/` 引用生效。 */
const POINTER_PREFIX = /见\s*`?$/;

/** 指针的节标记 = 紧跟文档名的那一段（至多两个）：再往后的 `「…」` 属于行文（如「不是『越长越好』的调参位」），校验会误伤。 */
function pointerSegment(segment: string): string {
  const m = segment.match(
    /^\s*((?:§\s*[^\s，。；、）)「」【】`（：/–~§-]+|「[^」]{1,60}」)(?:\s*(?:§\s*[^\s，。；、）)「」【】`（：/–~§-]+|「[^」]{1,60}」))?)/,
  );
  return m ? m[1] : "";
}

/** 节号 → 该文档是否有对应标题（`4` 匹配 `4. xxx`；`4.2` 匹配 `4.2 xxx`） */
function matchesSectionNumber(headings: string[], number: string): boolean {
  return headings.some(
    (h) =>
      h === number ||
      h.startsWith(`${number} `) ||
      h.startsWith(`${number}.`) ||
      h.startsWith(`${number}、`) ||
      h.startsWith(`${number}　`),
  );
}

/** 「标题」解析：整串命中正文即可；否则容忍展示措辞（首段 / 共享 2 字 CJK 片段——「点评链路」对标题「点评 / 出题链路（跨模块）」）。 */
function resolvesTitle(doc: DocEntry, title: string): boolean {
  const plain = stripMarkdown(title).trim();
  if (plain === "" || doc.text.includes(plain)) return true;
  const head = plain.split(/[ +·（→/、:：]/)[0]?.trim() ?? "";
  if (head !== "" && doc.text.includes(head)) return true;
  const cjk = [...plain].filter((ch) => /[\u4e00-\u9fff]/.test(ch));
  return cjk.some((ch, i) => i + 1 < cjk.length && doc.headings.some((h) => h.includes(ch + cjk[i + 1])));
}

/** `§<token>` 解析：纯 ASCII token（`POST` / `Components` / `SSE`）只认**标题前缀**——
 * 拿正文锚点兜底会让 `§SSE 事件集` 这类不存在的节因为正文里出现过 SSE 而假绿。 */
function resolvesSectionToken(doc: DocEntry, token: string): boolean {
  if (/^[\x20-\x7e]+$/.test(token)) return doc.headings.some((h) => h === token || h.startsWith(token));
  return doc.anchors.some((anchor) => anchor.includes(token));
}

/** 注释文本里的指针问题（空数组 = 全部可解析）：① 裸 `docs/xx.md` 必须存在；② `§…` 须有对应标题 / 锚点；③ `「…」` 须在该文档正文或标题里出现。 */
function pointerIssues(text: string): string[] {
  const index = docIndex();
  const issues: string[] = [];
  for (const { line, no } of commentedLines(text)) {
    const docs = [...line.matchAll(POINTER_DOC)];
    docs.forEach((docMatch, order) => {
      const path = docMatch[0];
      const doc = index.get(path);
      if (!doc) {
        issues.push(`L${no} 文档不存在: ${path}`);
        return;
      }
      if (!POINTER_PREFIX.test(line.slice(Math.max(0, docMatch.index - 8), docMatch.index))) return;
      const from = docMatch.index + path.length;
      const to = order + 1 < docs.length ? (docs[order + 1].index ?? line.length) : line.length;
      for (const m of pointerSegment(line.slice(from, to)).matchAll(POINTER_SECTION)) {
        if (m[1] !== undefined) {
          const token = m[1];
          const ok = /^\d+(?:\.\d+)*$/.test(token)
            ? matchesSectionNumber(doc.headings, token)
            : resolvesSectionToken(doc, token);
          if (!ok) issues.push(`L${no} ${path} 无此节: ${m[0]}`);
        } else if (m[2] !== undefined && !resolvesTitle(doc, m[2])) {
          issues.push(`L${no} ${path} 无此标题: ${m[0]}`);
        }
      }
    });
  }
  return issues;
}

describe("注释里的指针必须解析（源码侧守卫）", () => {
  it("packages/*/src 注释里引用的 docs 文档必须存在", () => {
    const hits = sourceFiles().flatMap((file) =>
      pointerIssues(file.text)
        .filter((issue) => issue.includes("文档不存在"))
        .map((issue) => `packages/${file.path}:${issue}`),
    );
    expect(hits).toEqual([]);
  });

  it("packages/*/src 注释里的 §节 / 「标题」必须能在该文档解析到", () => {
    const hits = sourceFiles().flatMap((file) =>
      pointerIssues(file.text)
        .filter((issue) => !issue.includes("文档不存在"))
        .map((issue) => `packages/${file.path}:${issue}`),
    );
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防解析器写错导致静默全绿）", () => {
    const pointerLines = sourceFiles()
      .flatMap((file) => file.text.split(/\r?\n/))
      .filter((line) => /见\s*`?docs\/[\w-]+\/[\w.-]+\.md/.test(line));
    expect(pointerLines.length).toBeGreaterThan(80);
    expect(docIndex().has("docs/ui/DESIGN.md")).toBe(true);
    expect(docIndex().get("docs/db/00-db-index.md")!.headings).toContain("事实源");
  });

  it("规则自检：三种形态各自命中与放行", () => {
    // ① 裸 docs 路径：必须存在
    expect(pointerIssues("// 见 docs/api/80-api-chat.md")).toEqual([]);
    expect(pointerIssues("// 见 docs/api/99-nonexistent.md")).toEqual(["L1 文档不存在: docs/api/99-nonexistent.md"]);
    // ② §节号 / §具名记号
    expect(pointerIssues("// 见 docs/api/50-api-delta.md §POST /api/v1/delta/compute")).toEqual([]);
    expect(pointerIssues("// 见 docs/db/00-db-index.md §事实源")).toEqual([]);
    expect(pointerIssues("// 见 docs/db/00-db-index.md §不存在的节")).toHaveLength(1);
    expect(pointerIssues("// 见 docs/design/10-data-model.md §7")).toEqual([]);
    expect(pointerIssues("// 见 docs/design/10-data-model.md §71")).toHaveLength(1);
    // ASCII token 只认标题前缀：正文里出现过 `SSE` 不等于存在「SSE 事件集」这一节
    expect(pointerIssues("// 见 docs/api/80-api-chat.md §SSE 事件集")).toHaveLength(1);
    expect(pointerIssues("// 见 docs/api/80-api-chat.md §POST /api/v1/chat")).toEqual([]);
    // ③ 「标题」：允许展示措辞，但整串 / 首段 / 2 字片段都对不上时必须红
    expect(pointerIssues("// 见 docs/ui/DESIGN.md「三栏」")).toEqual([]);
    expect(pointerIssues("// 见 docs/api/80-api-chat.md「甲乙丙丁戊己」")).toHaveLength(1);
    // 行文里的引号不是指针（紧跟文档名之后才算）；跨文档的标记不归相邻条目
    expect(pointerIssues("见 docs/design/config.md「可配 / 不可配边界」，不是「越长越好」的调参位")).toEqual([]);
    expect(pointerIssues("// 见 docs/api/80-api-chat.md §POST /api/v1/chat，再見 docs/db/00-db-index.md §事实源")).toEqual([]);
    // 非注释行不参与
    expect(pointerIssues('const url = "https://example.com/x.md";')).toEqual([]);
  });
});

describe("合同文档不写批次代号（文档侧守卫）", () => {
  const DOC_ROOTS = ["api", "db", "ui", "design"].map((name) => join(REPO_ROOT, "docs", name));

  /** `docs/{api,db,ui,design}` 下的 md（只认各目录顶层） */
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
