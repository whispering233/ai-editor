import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isAppleOS } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { commandHelpSections } from "./command-help";

const source = readFileSync(new URL("./entity-marks.ts", import.meta.url), "utf8");

describe("entity marks 装饰层（源码口径）", () => {
  it("Decoration.inline + data-entity-id；不写文档", () => {
    expect(source).toContain("Decoration.inline(");
    expect(source).toContain('"data-entity-id": id');
    expect(source).toContain('closest?.("[data-entity-id]")');
    expect(source).not.toContain("tr.insertText");
    expect(source).not.toContain("tr.replaceWith");
  });

  it("匹配走 shared findEntityMatches；只挂 hover，不抢点击", () => {
    expect(source).toContain("findEntityMatches");
    expect(source).toContain("handleDOMEvents");
    expect(source).toContain("emit(null)");
    expect(source).not.toContain("handleClickOn");
  });
});

const MOD = isAppleOS() ? "⌘" : "Ctrl";

const sections = commandHelpSections();
const section = (title: string) => {
  const found = sections.find((entry) => entry.title === title);
  if (found === undefined) throw new Error(`缺少分组：${title}`);
  return found;
};
const shortcutOf = (title: string, name: string) =>
  section(title).entries.find((entry) => entry.name === name)?.shortcut;

describe("commandHelpSections（帮助内容）", () => {
  it("三组齐全：写作工具条 / 编辑器内 / 快捷键", () => {
    expect(sections.map((entry) => entry.title)).toEqual(["写作工具条", "编辑器内", "快捷键"]);
  });

  it("条目名非空、组内不重名（重名会让 React key 撞车）", () => {
    for (const group of sections) {
      const names = group.entries.map((entry) => entry.name);
      expect(names.every((name) => name.trim().length > 0), group.title).toBe(true);
      expect(new Set(names).size, group.title).toBe(names.length);
    }
  });

  it("快捷键条目全部来自库字典并已平台化（不得漏出 Mod- 原文）", () => {
    const shortcuts = section("快捷键").entries.map((entry) => entry.shortcut ?? "");
    expect(shortcuts.every((value) => value.length > 0)).toBe(true);
    expect(shortcuts.filter((value) => value.includes("Mod"))).toEqual([]);
    expect(shortcutOf("快捷键", zh.formatting_toolbar.bold.tooltip)).toBe(`${MOD}+B`);
    expect(shortcutOf("快捷键", zh.formatting_toolbar.strike.tooltip)).toBe(`${MOD}+Shift+X`);
    expect(shortcutOf("快捷键", zh.formatting_toolbar.nest.tooltip)).toBe("Tab");
    expect(shortcutOf("快捷键", zh.formatting_toolbar.unnest.tooltip)).toBe("Shift+Tab");
    expect(shortcutOf("快捷键", "撤销")).toBe(`${MOD}+Z`);
    expect(shortcutOf("快捷键", "重做")).toBe(`${MOD}+Y`);
  });

  it("工具条条目名取自库字典 tooltip（不手抄库文案）", () => {
    const toolbar = zh.formatting_toolbar;
    const names = section("写作工具条").entries.map((entry) => entry.name);
    for (const label of [
      toolbar.bold.tooltip,
      toolbar.italic.tooltip,
      toolbar.underline.tooltip,
      toolbar.strike.tooltip,
      toolbar.colors.tooltip,
      toolbar.link.tooltip,
    ]) {
      expect(names).toContain(label);
    }
  });

  it("工具条条目含「保存」且带说明（加按钮就补条目，同 DESIGN.md `command-help` 条）", () => {
    const save = section("写作工具条").entries.find((entry) => entry.name === "保存");
    expect(save?.note).toContain("自动保存");
  });

  it("编辑器内条目名取自库字典（添加块按钮）且斜杠菜单提示即库 placeholder", () => {
    const names = section("编辑器内").entries.map((entry) => entry.name);
    expect(names).toContain(zh.side_menu.add_block_label);
    const slashMenu = section("编辑器内").entries.find((entry) => entry.name === "斜杠菜单");
    expect(slashMenu?.note).toContain(zh.placeholders.default);
  });
});

function read(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), "utf8");
}

const documentEditor = read("./document-editor.tsx");
const toolbar = read("./editor-toolbar.tsx");
const css = read("./blocknote.css");
const chapterEditor = read("../manuscript/chapter-editor.tsx");

describe("查找扩展挂进编辑器", () => {
  it("`useCreateBlockNote` 的 extensions 含 find 扩展（与另外三层装饰同款）", () => {
    const from = documentEditor.indexOf("extensions: [");
    expect(from).toBeGreaterThan(-1);
    const end = documentEditor.indexOf("]", from);
    expect(end).toBeGreaterThan(from);
    expect(documentEditor.slice(from, end)).toContain("find.extension");
  });

  it("`Mod+F` 判据只用 isFindShortcut（不得回退成 isEditableShortcutTarget）", () => {
    expect(documentEditor).toContain("isFindShortcut(");
    expect(documentEditor).not.toContain("isEditableShortcutTarget");
  });
});

describe("查找条挂在工具条第二行", () => {
  it("工具条渲染 FindBar，且只在可编辑态注入 find（只读预览无入口）", () => {
    expect(toolbar).toContain("<FindBar");
    const from = documentEditor.indexOf("<EditorToolbar");
    expect(from).toBeGreaterThan(-1);
    expect(documentEditor.slice(from, from + 400)).toContain("find={{");
  });

  it("两种搜索高亮 class 的样式都在 blocknote.css（色值走 token，不写死）", () => {
    expect(css).toContain(".find-match {");
    expect(css).toContain(".find-match-current {");
    expect(css).toContain("var(--ant-color-warning)");
  });
});

describe("全部替换的留档接线", () => {
  it("条：只有替换成功（count > 0）才通知页面，且替换不动 tooltip / 提示形态", () => {
    const bar = read("./find-bar.tsx");
    expect(bar).toContain("handle.replaceAll(replacement)");
    expect(bar).toContain("if (count > 0) onReplacedAll?.();");
    expect(bar).toContain("handle.replaceCurrent(replacement)");
  });

  it("章页：force 标志读到即清除，并随下一次自动保存发出；参考资料页不传 onReplaceAll", () => {
    expect(chapterEditor).toContain("forceSnapshotRef.current = true");
    const from = chapterEditor.indexOf("forceSnapshotRef.current = false");
    expect(from).toBeGreaterThan(-1);
    expect(chapterEditor.slice(from, from + 200)).toContain("saveRef.current(text, { forceSnapshot })");
    expect(chapterEditor).toContain("replaceDisabled={saveState === \"saving\"}");
    const referenceDetail = read("../../pages/ReferenceDetail.tsx");
    expect(referenceDetail).not.toContain("onReplaceAll");
  });

  it("装配链：DocumentEditor 把 onReplacedAll / replaceDisabled 透传给工具条", () => {
    expect(documentEditor).toContain("onReplacedAll: onReplaceAll");
    expect(documentEditor).toContain("replaceDisabled,");
    expect(toolbar).toContain("onReplacedAll={find.onReplacedAll}");
  });
});

describe("Esc 三态链：查找条先于专注", () => {
  it("chapter-editor 的捕获阶段处理里 `findOpen` 分支在 `setFocusMode(false)` 之前", () => {
    const from = chapterEditor.indexOf("window.addEventListener(\"keydown\", onKeyDown, true)");
    expect(from).toBeGreaterThan(-1);
    const body = chapterEditor.slice(chapterEditor.lastIndexOf("useEffect", from), from);
    const findAt = body.indexOf("if (findOpen)");
    const focusAt = body.indexOf("setFocusMode(false)");
    expect(findAt).toBeGreaterThan(-1);
    expect(focusAt).toBeGreaterThan(findAt);
    expect(body).toContain("event.preventDefault()");
  });

  it("查找条开关由编辑器上报（onFindOpenChange），条自身在 Esc 时关闭", () => {
    expect(documentEditor).toContain("onFindOpenChange?.(findOpen)");
    expect(chapterEditor).toContain("onFindOpenChange={setFindOpen}");
    const bar = read("./find-bar.tsx");
    expect(bar).toContain("event.key === \"Escape\"");
    expect(bar).toContain("onClose()");
  });
});
