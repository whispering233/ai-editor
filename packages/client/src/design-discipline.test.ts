// 视觉纪律守卫（T9）：用源码扫描把 DESIGN.md §Do's and Don'ts 的硬约束变成可执行断言。
// 为什么需要它：收敛掉的四类「历史遗留」（双图标库 / 硬编码色 / `!` 前缀类 / 手写字号）
// 都是"改完就没人拦得住"的类别；且 antd 样式是运行时注入的**无层 CSS**，会静默压掉 Tailwind 工具类
// ——这种失效不报错、只在浏览器里肉眼可见，必须由测试兜住。
//
// 规则与白名单（改白名单必须先改 DESIGN.md 并说明理由）：
// `RULES` 常量（源码扫描规则，逐条自检见文件末尾）：
// 1. lucide-import      图标一律 @ant-design/icons（lucide 已退役）
// 2. hardcoded-color    颜色只经 antd token / 语义变量；白名单：AntdProvider（token 定义唯一允许处）
// 3. important-class    `!` 前缀类会掩盖「antd 无层 CSS 覆盖 Tailwind」这一事实，禁
// 4. ad-hoc-font-size   字号只有四档（20/16/14/12），手写 px/rem 字号禁
// 5. primary-bg-token   `colorPrimaryBg` 一类「主色浅底」在深墨 seed 下派生成中灰，禁作底色
// 6. dropdown-menu-selectable  调用点不得另起一套下拉选中态（`selectable` 命中）
// 另 12 条独立守卫（不在 `RULES` 表内，写法各异）：antd-root-override / cssvar-scope /
// no-dynamic-class / button-variant-color / danger-color-variant / dead-token /
// error-banner-shell / dialog-width-prop / unsaved-guard-shell / error-text-shell /
// link-shell / alert-error-shell。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// `URL.pathname` 在 Windows 上是 `/C:/…` 形态，fs 会把它当相对路径拼成 `C:\C:\…`；
// 一律经 fileURLToPath 转成平台路径。
const SRC = fileURLToPath(new URL(".", import.meta.url));

interface Rule {
  id: string;
  /** 返回该行是否违规（逐行扫描） */
  violationsIn: (line: string) => boolean;
  /** 该文件是否豁免此规则 */
  allow?: (file: string) => boolean;
}

/** 颜色白名单：token 定义处（唯一允许硬编码色值的地方） */
const COLOR_ALLOW = ["components/AntdProvider.tsx"];

/** 拦截 className 里以 `!` 开头的 Tailwind token（`!` 还有 `!==` 等用途，故先取 className 串） */
function importantClasses(line: string): string[] {
  return [...line.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)]
    .flatMap((m) => (m[1] ?? m[2] ?? "").split(/\s+/))
    .filter((token) => token.startsWith("!"));
}

/** antd 自身会声明的属性 —— 挂在组件根元素上会被无层 CSS 压掉（Tailwind 在 @layer utilities） */
const ANTD_OVERRIDDEN_PROPS =
  /(?:^|\s)(?:w-\d|h-\d|px-|py-|ps-|pe-|pt-|pb-|pl-|pr-|justify-|cursor-|rounded-(?:sm|md|lg|xl|2xl|full)|text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|\[\d))/;

/** 逐组件的额外禁项：**同一个类在不同组件上语义相反**，所以不能按类前缀一刀切——
 * `w-full` 在 `Input` 上冗余无害（antd 已注入 `width:100%`），在 `InputNumber` 上却静默失效
 * （antd 注入 `width: controlWidth` = 90px）。drop-in 写法见 `docs/ui/DESIGN.md` §Known Gaps。*/
const ANTD_ROOT_EXTRA_PROPS: Record<string, RegExp> = {
  InputNumber: /(?:^|\s)w-full(?:\s|$)/,
};

const ANTD_GUARDED_COMPONENTS = ["Button", "Input", "InputNumber"];

/** 取出 JSX 开标签（大括号深度归零后的第一个 `>`），避免把子元素/图标上的类误判为根元素类 */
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

/** 去掉属性值里的 `{}` 表达式（可能嵌套）：子元素/图标上的类不算根元素类，且表达式无法静态求值 */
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

/** antd v6 的 Button 只在 `color` 与 `variant` **同时**给出时才走 color/variant 分支
 * （antd/es/button/Button.js：`if (color && variant) ...`），否则静默回落 `['default','outlined']`
 * ——即 `variant="text"` 会渲染成带边框的 outlined 按钮（实测踩坑：同一角色图标按钮一半有边框
 * 一半没有）。要么写 `color="default" variant="text"`，要么用遗留 `type="text"`。*/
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

/** `danger` 糖只在 `color` 与 `variant` **未同时**给出时生效（同上 `Button.js` 分支）——
 * `color="default" variant="text" danger` 里的 `danger` 被静默忽略（实测渲染为常规墨色，
 * 不可恢复操作的危险色信号丢失）。危险色一律写 `color="danger" variant="text"`。*/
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
    // colorPrimaryBg 是「主色浅底」，但主色 seed 是深墨 #37352f：antd 对该 seed 派生的
    // colorPrimaryBg 实测为 #787771（中灰）——压在 colorText（同为 #37352f）上当底色即不可读。
    // 次级面/选中面一律用 colorFillTertiary（= {colors.surface-muted} = Tailwind bg-accent）。
    id: "primary-bg-token",
    violationsIn: (line) => /colorPrimaryBg\b/.test(line),
  },
  {
    // 会话列表选中态（用户反馈 #4）：antd `Dropdown` 自带一套 menu 样式，**不吃 `Menu` 组件 token**
    // （`antd/es/dropdown/style/index.js` 的 `&-selected` 直接取全局 `controlItemBgActive`）——历史上这里
    // 就是选中项不可读的现场（主色 seed 是深墨，该 token 派生中深灰，实测 2.26:1）。
    // 可读性现由全局选中面 token（`AntdProvider` 的 `controlItemBgActive*` + `antd-tokens.test.ts` 对比度守卫）
    // 兜住，但会话/列表的选中态语言仍统一走 x `Conversations`（两行项语义 + 灰面 + colorText），
    // 禁止在调用点另起一套（否则又会出现「文档登记灰面、像素另一套」）。
    id: "dropdown-menu-selectable",
    violationsIn: (line) => /\bselectable\b/.test(line),
  },
  {
    // 可点内联引用（`DESIGN.md` §Components `ref-chip`）的家族串：只允许出现在唯一实现里。
    // ⚠ 不要写成 `rounded-*`——那是「`rounded` + 零个或多个连字符」，会漏掉全部 `rounded-md` 站点，
    // 反而命中书架「已打开」的静态胶囊（裸 `rounded`，有意不迁移——形态与 `type-badge` 不同，不并进 `ref-chip`）。
    id: "ref-chip-shell",
    violationsIn: (line) => /rounded-(?:sm|md) border border-border px-1\.5 py-0\.5/.test(line),
    allow: (file) => file === "components/ui/ref-chip.tsx",
  },
  {
    // 卡形加载占位（`DESIGN.md` §Components `skeleton-block`）：壳串只允许出现在唯一实现里。
    // **正则与圆角无关**（`md|lg`）：骨架圆角跟着 `card` 档位走，只钉一个档位就会在换档后
    // 对新抄的另一个档位漏报。人物页那两处是**有意不收**的例外（它是两列假卡、加载后是
    // tabs + 单卡，形态本就不一致）——它一旦改成真卡形态，就从白名单里拿掉。
    id: "skeleton-block-shell",
    violationsIn: (line) => /space-y-3 rounded-(?:md|lg) border border-border p-4/.test(line),
    allow: (file) => file === "components/ui/skeleton-block.tsx" || file === "components/character/character-detail.tsx",
  },
  {
    // 错误面裸卡（2026-12）：同语义的 5 处「muted 提示框 + 重试」已收口到 `ErrorBanner`。
    // 这条签名**只有**错误面在用——3 处合法骨架（人物页两列假卡 / 回收站 `Skeleton`）不含
    // `text-sm text-muted-foreground`，所以不需要白名单；一旦有人手写新的错误面，这里就红。
    id: "raw-error-card",
    violationsIn: (line) => /rounded-md border border-border p-4 text-sm text-muted-foreground/.test(line),
  },
];

/** 动态拼接的 Tailwind 类名（`className={`bg-tag-${tint}`}`）：Tailwind 只在源码里扫**字面量**类名，
 * 拼接出来的类不会被生成——DOM 上有类、CSS 里没有样式，表现是「背景透明/字号失效」而不报错
 * （实测踩坑：标签 tint 静态查表前，chip 类名在 DOM 却无色）。含 `-${` 的 className 模板串即拦。 */
function dynamicClassConcat(source: string): boolean {
  for (const m of source.matchAll(/className=\{`([^`]*)`\}/g)) {
    if (/-\$\{/.test(m[1] ?? "")) return true;
  }
  return false;
}

/** 采集 src 下所有非测试源码文件（相对 src 的 posix 风格路径） */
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

/** 错误条壳串（`components/ui/error-banner.tsx` 内部常量）与允许出现它的文件——
 * 三处豁免按 DESIGN.md `error-banner` 点名：整页崩溃兜底 / 全局 fixed 横幅 / 状态冲突警示块 */
/** 旧「墨色链接」写法（DESIGN.md §Colors「Link」）：链接是蓝的（`text-link`），墨色链接一律不许再写。
 * 两种历史形态都收：`text-primary hover:underline`（7 处）与 `hover:text-primary`（3 处）。 */
const LEGACY_LINK_SITES = ["text-primary hover:underline", "hover:text-primary"];

/** `Alert type="error"` 的唯一豁免：`ChatPanel` 的流式错误条（`banner` + `showIcon` + `closable`，
 * 可关闭的瞬态信号，不是加载失败；`ErrorBanner` 没有关闭动作也不带图标，硬套会丢能力）。
 * 其余错误面一律走 `components/ui/error-banner.tsx`（DESIGN.md `error-banner`）。 */
const ALERT_ERROR_ALLOW = ["components/chat/ChatPanel.tsx"];

const SHELL_CLASS = "border-destructive/30 bg-destructive/10";
const ERROR_BANNER_ALLOW = [
  "components/ui/error-banner.tsx",
  "components/feedback/ErrorBoundary.tsx",
  "components/feedback/FeedbackHost.tsx",
  "components/delta/compute-preview.tsx",
];

/** 错误文案色（`DESIGN.md` §Colors「交互与语义」Error text）：`--error-text` 只覆盖**裸底**上的错误文字
 * （白 / 灰面 / 容器）。红淡底是合成面，`--error-text` 的实测值不覆盖它 ⇒ 红底块里的字仍是
 * `text-destructive`（换色前必须先按 alpha 合成重算对比度，见 `docs/design/backlog.md`「红淡底上的错误文案仍是 `text-destructive`」）。
 *
 * 豁免只有两类：① 同一字面量里同时含 `bg-destructive`（= 红底块里的字，逐行判定）；
 * ② 文件级白名单。**为什么不用行级白名单**：`compute-preview` 的红底块把块首（带 `bg-destructive/10`）
 * 与块内标题 / 说明 / 列表项分在不同行，行级名单要么漏掉那些行、要么逼出「为过守卫而换色」。
 *
 * 白名单里后两个（`ChatPanel` 的提案 `stale`、`change-summary` 的变更「跳过」）是**状态轴**，
 * 不是错误文案：它们标的是「这条数据已失效 / 这一步被跳过」，换成错误色等于把状态说成故障。 */
const ERROR_TEXT_ALLOW = [
  "components/ui/error-banner.tsx",
  "components/feedback/FeedbackHost.tsx",
  "components/delta/compute-preview.tsx",
  "components/ui/context-menu.tsx",
  "components/feedback/ErrorBoundary.tsx",
];

/** 行级豁免：**状态轴**（不是错误文案）。文件级白名单会把这两个文件里的真错误文案一起放过
 * （`ChatPanel` 1600 行、错误面密集：独立复核实测插入一行裸底「保存失败」仍全绿），所以只放行这一行。
 * 判据是「这行在标状态」而不是「这行属于某个文件」。 */
const ERROR_TEXT_LINE_ALLOW: RegExp[] = [/proposal\.status === "stale"/, /isSkipped\s*\?/];

/** 「静止态」红淡底的类 token：`hover:` / `group-hover:` / `focus:` 等**变体**不算
 * （字仍悬在裸底上，依旧不达 AA；上一版用 `includes("bg-destructive")` 会把它们一起放过）。 */
const STATIC_DESTRUCTIVE_BG = /(?:^|[\s"'`])bg-destructive(?:\/\d+)?(?=[\s"'`]|$)/;

/** 抹掉「红底块的字面量」后，剩下的 `text-destructive` 次数。
 * 判定看**同一个字符串字面量**：`className="… bg-destructive/10 … text-destructive"` 是红淡底上
 * 的字，豁免；另起一个字面量写 `text-destructive` 就是裸底文案，命中。 */
function bareErrorTextHits(line: string): number {
  const withoutErrorSurfaces = line.replace(/"[^"]*"|`[^`]*`/g, (whole) =>
    STATIC_DESTRUCTIVE_BG.test(whole) ? '""' : whole,
  );
  return [...withoutErrorSurfaces.matchAll(/text-destructive\b/g)].length;
}

/** 该行是否属于「裸底错误文案」：命中了 `text-destructive`，且不在红底字面量 / 状态轴行里（供自检）。 */
function isBareErrorTextLine(line: string): boolean {
  if (bareErrorTextHits(line) === 0) return false;
  return !ERROR_TEXT_LINE_ALLOW.some((pattern) => pattern.test(line));
}

/** 裸底错误文案的落点（带行号与截断原文，命中清单要能直接贴进 review）。
 * 只扫 `.tsx`：这个类是写在 JSX `className` 里的，`.ts` 里出现等于抄了一份常量串（同样该拦，
 * 但那是 `ref-chip-shell` / 组件归并的活，本规则不越界）。 */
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

/** 离开闸门的调用点白名单：只剩闸门自身 + 两个薄接线层。
 * 页面级调用点一律经 `useUnsavedGuard`（叶子自注册）——任何新页面想绕开都进不来。 */
const UNSAVED_GUARD_ALLOW = [
  "hooks/use-unsaved-guard.ts",
  "hooks/use-leave-guard.ts",
  "hooks/use-back-guard.ts",
];

/** 旧两 hook 的直接调用数（逐行扫描用；命中样例见「守卫规则自检」）。
 * 为何禁止直接调：后退那一路的第二个参数传 raw `confirmDiscard` 会绕过 `lib/leave-guard.ts`
 * 的在途单槽（同一时刻弹两个框），而两个参数名看不出差别——实测 3 个调用点错了 2 个。 */
function legacyGuardHits(text: string): string[] {
  return [...text.matchAll(/\buse(?:LeaveGuard|BackGuard)\s*\(/g)].map((m) => m[0]);
}

/** 全仓违规点（`快照 → 例外表 → 命中行号`） */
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

/** `<DialogContent …>` 开标签里出现 Tailwind 宽度类即违规：
 * `.ant-modal { max-width }` 是无层 CSS，会静默压掉 `@layer utilities` 的 `max-w-*` */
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

/** 采集 src 下所有 `.css`（dead-token 守卫要扫真 CSS 消费者；`sourceFiles()` 只收 ts/tsx） */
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

/** Tailwind 主题命名空间 → 工具类前缀**正则片段**。前缀表漏一项就是误杀活 token：
 * - `color` 要含按边描边（`border-t-*` 等）与 `drop-shadow`；
 * - `radius` 要允许按边/按角（`rounded-b-xl` 消费 `--radius-xl` 是真实写法，`dialog.tsx` 的页脚就是）；
 * - `radius` / `font` 不是 `--color-*`，没有这两项 `--radius-*` / `--font-sans` 会被判死 */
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

/** 单行声明的 CSS 变量（本仓 `index.css` 的变量全是一行一条，多行值不在守卫范围内） */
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

/** 剥掉「声明行」，只留选择器 / `@apply` / 其他规则——
 * 不剥的话 `--color-tag-sky: var(--tag-sky)` 这种成对映射会让每条变量自匹配，
 * 对要防的「抄 shadcn 变量块」场景恒绿；而 `@apply outline-ring/50` 这类真用法必须留下 */
function stripVarDeclarations(text: string): string {
  return text.replace(/^\s*--[a-z0-9-]+\s*:[^;]*;.*$/gm, "");
}

/** 纯函数：给定声明与「可消费面」，返回无人消费的变量（自检用） */
function findDeadVars(decls: CssVarDecl[], haystack: string): string[] {
  // 门面映射：`--color-<k>: var(--x)` ⇒ `--x` 的消费可以经由 `*-<k>` 工具类完成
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

/** 为什么要它：`index.css` 是从 shadcn 模板搬来的，`--color-sidebar-*` / `--secondary` /
 * `--card-foreground` 靠「同名前缀的无关标识符」（`sidebarCollapsed`）躲过了一轮轮 grep，
 * 一直躺到 2026-11。规则：**声明了没人用 = 红**。
 *
 * 两个**有意的口径**（别当缺陷改）：
 * 1. **只查 `index.css` 的声明**：`blocknote.css` 的 `--bn-*` 是给库读的主题映射，消费者在
 *    `node_modules` 里，扫全部 css 会把它们全部误报。
 * 2. **注释行不进消费面**：否则随便一句 `// 旧写法 var(--ghost)` 就能让死 token 恒绿。 */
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

/** 注释行豁免：规则扫的是「真正生效的代码」。注释里写清「为什么禁某个 token / 某个色值实测是多少」
 * 是文档职责（DESIGN.md 同款内容），不能因此把守卫变成「禁写注释里的关键词」。 */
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
    // 为什么需要它：antd 的 cssVar 变量注入在「组件级 class 作用域」，不注入 :root；
    // index.css 的 `:root { --primary: var(--ant-color-primary) }` 映射只有在 <html> 也带上
    // 同一个 key class 时才解析得到值——一旦两处字面量脱钩，全站语义色（bg-card/border-border/
    // text-muted-foreground/bg-primary…）会静默变透明，且类型检查与既有测试全绿（2026-09 实际发生）。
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
    // 违规：普通页面里的裸底 12–14px 错误文案（本卡迁移前的原样）
    expect(bareErrorTextHits(`<p className="text-sm text-destructive">{saveError}</p>`)).toBe(1);
    // 豁免：同一字面量里含 `bg-destructive` = 红淡底块上的字（合成面，实测值不覆盖）
    expect(bareErrorTextHits(`<p className="text-sm text-destructive bg-destructive/10" />`)).toBe(0);
    // 同一行既有块首红底又有块内裸字：只豁免红底那一处，裸字仍算违规
    expect(
      bareErrorTextHits(`<div className="bg-destructive/10"><span className="text-destructive" /></div>`),
    ).toBe(1);
    // 文件级白名单：红底块的多行字（`compute-preview`）与状态轴（提案 stale / 变更跳过）
    expect(ERROR_TEXT_ALLOW.includes("components/delta/compute-preview.tsx")).toBe(true);
    expect(ERROR_TEXT_ALLOW.includes("pages/Dashboard.tsx")).toBe(false);
    // 变体不算静止态红底：`hover:bg-destructive/10` 上的字仍悬在裸底上 ⇒ 违规
    expect(bareErrorTextHits(`<p className="text-sm text-destructive hover:bg-destructive/10" />`)).toBe(1);
    // 状态轴改**行级**豁免：同一文件里的裸底文案仍违规，只有标状态那行放过
    expect(isBareErrorTextLine('proposal.status === "stale" && "text-destructive",')).toBe(false);
    expect(isBareErrorTextLine('isSkipped ? "text-destructive" : "text-muted-foreground",')).toBe(false);
    expect(isBareErrorTextLine('<p className="text-xs text-destructive">保存失败，请重试</p>')).toBe(true);
    // 注释里写着类名不算违规（`field-error.tsx` 的说明就写了它）
    expect(bareErrorTextSites().filter((site) => site.startsWith("components/ui/field-error.tsx"))).toEqual(
      [],
    );
  });

  it("unsaved-guard-shell 命中旧两 hook、放过闸门入口", () => {
    expect(legacyGuardHits("useBackGuard(dirty, confirm)")).toEqual(["useBackGuard("]);
    expect(legacyGuardHits("useLeaveGuard(dirty, confirm)")).toEqual(["useLeaveGuard("]);
    // 闸门入口、import 语句与注释里的名字命中：不属违规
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
    // 合法样例不得误报
    expect(importantClasses(`className="mb-0 text-sm"`)).toEqual([]);
    expect(RULES[0].violationsIn(`import { Button } from "antd";`)).toBe(false);
    expect(RULES[3].violationsIn(`className="w-[calc(100%-2rem)]"`)).toBe(false);
  });

  it("ref-chip-shell 命中手写家族串、放过组件自身与静态胶囊", () => {
    const rule = RULES.find((item) => item.id === "ref-chip-shell");
    expect(rule).toBeDefined();
    // 需迁移的两种圆角档都要命中
    expect(
      rule?.violationsIn(`className="rounded-md border border-border px-1.5 py-0.5 text-foreground"`),
    ).toBe(true);
    expect(
      rule?.violationsIn(`className="rounded-sm border border-border px-1.5 py-0.5 hover:bg-muted"`),
    ).toBe(true);
    // 裸 `rounded`（书架「已打开」静态胶囊）有意不迁移 ⇒ 不得误报
    expect(
      rule?.violationsIn(`className="rounded border border-border px-1.5 py-0.5 text-xs"`),
    ).toBe(false);
    // 唯一实现自身豁免；调用点不豁免
    expect(rule?.allow?.("components/ui/ref-chip.tsx")).toBe(true);
    expect(rule?.allow?.("pages/EntityDetail.tsx")).toBe(false);
  });

  it("skeleton-block-shell 命中手写壳串、放过组件自身与人物页例外", () => {
    const rule = RULES.find((item) => item.id === "skeleton-block-shell");
    expect(rule).toBeDefined();
    // 两档圆角都要拦：骨架圆角跟着 `card` 走，只钉一档会在换档后漏报
    expect(
      rule?.violationsIn(`<div className="space-y-3 rounded-lg border border-border p-4">`),
    ).toBe(true);
    expect(
      rule?.violationsIn(`<div className="space-y-3 rounded-md border border-border p-4">`),
    ).toBe(true);
    // 只差一个属性就不算同一个壳（行距 / 内边距 / 描边任一不同即另一种形态）
    expect(
      rule?.violationsIn(`<div className="space-y-2 rounded-md border border-border p-4">`),
    ).toBe(false);
    expect(rule?.allow?.("components/ui/skeleton-block.tsx")).toBe(true);
    // 人物页例外：有意不收（骨架与加载后形态不一致），改形态后必须从白名单拿掉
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
    // 骨架不是错误面：缺 `text-sm text-muted-foreground` 就不命中（两处已登记的例外）
    expect(
      rule?.violationsIn(`<div className="space-y-3 rounded-md border border-border p-4">`),
    ).toBe(false);
    expect(
      rule?.violationsIn(`<div key={col} className="rounded-md border border-border p-4">`),
    ).toBe(false);
    // `ErrorBanner` 的壳是红淡底（`bg-destructive/10`），不是 muted 裸卡
    expect(
      rule?.violationsIn(
        `"rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"`,
      ),
    ).toBe(false);
    // 零白名单：这条规则不接受任何豁免（否则等于给“新抄一处”留口子）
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
    // `dangerouslySetInnerHTML` 一类前缀不得误报（无 color 时也不该命中）
    expect(dangerIgnoredByColorVariant(`<Button color="x" variant="y" dangerouslySetInnerHTML={{ __html: "" }} />`)).toBe(false);
  });

  it("antd-root-override 命中根元素、放过子元素", () => {
    expect(antdRootOverrides(`<Button className="w-20">提交</Button>`)).toBe(true);
    expect(antdRootOverrides(`<Input className="h-8" />`)).toBe(true);
    // 子元素（图标 / 包装层）上的类不算违规：antd 只在自己根元素上声明属性
    expect(antdRootOverrides(`<Button icon={<DeleteOutlined className="text-sm" />} />`)).toBe(
      false,
    );
    expect(antdRootOverrides(`<div className="w-52"><Input value="" /></div>`)).toBe(false);
    // 合法类：外边距/伸缩/非 antd 组件
    expect(antdRootOverrides(`<Button className="mb-1" block />`)).toBe(false);
    expect(antdRootOverrides(`<div className="w-52 text-sm" />`)).toBe(false);
    // 逐组件禁项必须**不对称**：`w-full` 只在 InputNumber 上无效（Input 已注入 width:100%）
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
    // 剥声明行后，成对映射不能再自证存活
    expect(stripVarDeclarations("--color-live: var(--live);")).toBe("");
  });
});

describe("实体类型中文名的单一来源（2026-11 收敛后守卫）", () => {
  // 历史上 client 里同时存在 5 份手抄的「类型 → 中文名」表（Delta 徽标 / 回收站 / 关系对话框 /
  // 概览卡 / 实体列表），值一致但新增类型要记得同步 5 处，且改名会静默漂移。
  // 现在唯一来源 = shared `ENTITY_TYPE_LABELS`；本守卫挡住「再抄一份」。
  it("源码里不得出现手抄的类型→中文名表（只能派生 shared ENTITY_TYPE_LABELS）", () => {
    const offenders = FILES.filter((file) => /character:\s*"人物"/.test(file.text)).map((file) => file.path);
    expect(offenders).toEqual([]);
  });
});
