// 查找条接线的源码守卫（仓内无 jsdom：装配点用源码扫描钉住，交互由浏览器核对）。
// 契约 = docs/design/97-find-replace.md §2 / §6：装饰层挂在编辑器扩展里、`Mod+F` 判据单源、
// 条挂在工具条第二行、`Esc` 三态链里查找条排在专注之前。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
    // 参考资料详情不注入 onReplaceAll ⇒ 不发 force_snapshot（无快照体系，见 97 §1）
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
    // 取该处理器的函数体（从 effect 起点到注册监听）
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
