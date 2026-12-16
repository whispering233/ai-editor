import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./entity-hover-card.tsx", import.meta.url), "utf8");

describe("EntityHoverCard（源码口径）", () => {
  it("类型 / 名字 / 别名 / 摘要 + 查看档案链接", () => {
    expect(source).toContain("ENTITY_TYPE_LABELS[entity.type]");
    expect(source).toContain("别名：");
    expect(source).toContain("entitySummaryLines(entity)");
    expect(source).toContain("查看档案");
  });

  it("链接目标单源 = entityDetailPath；位置走 entityCardPosition", () => {
    expect(source).toContain("entityDetailPath(entity.type, entity.id)");
    expect(source).toContain("entityCardPosition(");
  });
});

function read(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), "utf8");
}

const chapterEditor = read("./chapter-editor.tsx");
const panelHeader = read("../ui/panel-header.tsx");

describe("宽度测量与折叠判据", () => {
  it("宽度单源 = useElementWidth，挂在 section 上（与批注定位共用同一节点）", () => {
    expect(chapterEditor).toContain("useElementWidth<HTMLElement>()");
    expect(chapterEditor).toContain("chapterHeaderDensity(sectionWidth)");
    expect(chapterEditor).toContain("ref={onSectionRef}");
    expect(chapterEditor).toContain("annotationRootRef.current = node");
  });

  it("折叠只在 ChapterEditor 内实现：PanelHeader 不引入折叠 / 章节头判据", () => {
    expect(panelHeader).not.toContain("chapter-header");
    expect(panelHeader).not.toContain("density");
    expect(panelHeader).not.toContain("WRITING_HEADER");
  });
});

describe("两档动作组", () => {
  it("宽列直接展示、窄列收进「更多」（同一份导出菜单、同一份禁用判据）", () => {
    expect(chapterEditor).toContain('headerDensity === "full"');
    expect(chapterEditor).toContain("<EllipsisOutlined");
    expect(chapterEditor.match(/EXPORT_MENU_ITEMS/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(chapterEditor).toContain("const actionsState = {");
    expect(chapterEditor).not.toContain("disabled: editorApi === null");
    expect(chapterEditor).not.toContain("disabled={editorApi === null}");
  });

  it("三个本机开关收进「AI 辅助」Popover（页头不再有文字型控件）", () => {
    expect(chapterEditor).toContain("<Popover");
    expect(chapterEditor).toContain('aria-label="行内补全"');
    expect(chapterEditor).toContain('aria-label="停顿自动"');
    expect(chapterEditor).toContain('aria-label="AI 辅助"');
    expect(chapterEditor).not.toContain('<span className="text-xs text-muted-foreground">补全</span>');
  });
});

const detachedEditor = readFileSync(new URL("./chapter-editor.tsx", import.meta.url), "utf8");

function functionSource(start: string): string {
  const from = detachedEditor.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  const end = detachedEditor.indexOf("\n  }\n", from);
  expect(end).toBeGreaterThan(-1);
  return detachedEditor.slice(from, end);
}

describe("卸载标志与 flush 同一个 effect（cleanup 里先置位、再落盘）", () => {
  it("`unmountedRef.current = true` 出现在 `autosave.flush()` 之前，且 setup 复位置 `false`", () => {
    const from = detachedEditor.indexOf("unmountedRef.current = false");
    expect(from).toBeGreaterThan(-1);
    const end = detachedEditor.indexOf("}, [autosave]);", from);
    expect(end).toBeGreaterThan(from);
    const effect = detachedEditor.slice(from, end);
    const marked = effect.indexOf("unmountedRef.current = true");
    const flushed = effect.indexOf("autosave.flush()");
    expect(marked).toBeGreaterThan(-1);
    expect(flushed).toBeGreaterThan(marked);
    expect(effect).toContain("void autosave.flush()");
  });
});

describe("保存失败分支按「是否已卸载」分流", () => {
  it("`saveContent` 的 catch 分支含 `unmountedRef.current`；门内只报告并 `return false`，state 写入全在门后", () => {
    const source = functionSource("async function saveContent");
    const gate = source.indexOf("if (unmountedRef.current) {");
    expect(gate).toBeGreaterThan(-1);
    expect(source.slice(source.indexOf("} catch (err) {"))).toContain("unmountedRef.current");
    const detached = source.slice(gate, source.indexOf('setSaveState("idle")', gate));
    expect(detached).toContain("reportDetachedSaveFailure(action);");
    expect(detached).toContain("return false;");
    for (const write of [
      'setSaveState("idle")',
      "setConflictOpen(true)",
      "setSaveError(failure.message)",
      "setContent(null)",
    ]) {
      expect(source.indexOf(write)).toBeGreaterThan(gate);
    }
    const report = functionSource("function reportDetachedSaveFailure");
    expect(report).toContain("detachedSaveFailureMessage({");
    expect(report).toContain("label: chapterLabel ?? chapterTitle");
    expect(report).toContain("action })");
    expect(report).toContain("if (message === null) return;");
    expect(report).toMatch(/showToast\(message, "error", "save"\)/);
    expect(report).not.toMatch(/kind:\s*action/);
    expect(report).not.toContain('action === "conflict"');
  });
});
