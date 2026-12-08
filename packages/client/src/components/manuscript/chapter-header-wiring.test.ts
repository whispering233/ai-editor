// 页头折叠的源码守卫（仓内无 jsdom：装配点用源码扫描钉住，观感由浏览器核对）。
// 契约 = docs/ui/DESIGN.md `writing-page`「页头动作组与『更多』」「页头按正文列宽折叠」。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
    // 导出四项只定义一次，宽列下拉与窄列子菜单都引用它
    expect(chapterEditor.match(/EXPORT_MENU_ITEMS/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    // 禁用判据单源 = actionsState（按钮与菜单项都读它）
    expect(chapterEditor).toContain("const actionsState = {");
    expect(chapterEditor).not.toContain("disabled: editorApi === null");
    expect(chapterEditor).not.toContain("disabled={editorApi === null}");
  });

  it("三个本机开关收进「AI 辅助」Popover（页头不再有文字型控件）", () => {
    expect(chapterEditor).toContain("<Popover");
    expect(chapterEditor).toContain('aria-label="行内补全"');
    expect(chapterEditor).toContain('aria-label="停顿自动"');
    expect(chapterEditor).toContain('aria-label="实体高亮"');
    expect(chapterEditor).toContain('aria-label="AI 辅助"');
    // 旧的三段文字开关（「补全」「自动」「实体」带 label）不得回退
    expect(chapterEditor).not.toContain('<span className="text-xs text-muted-foreground">补全</span>');
  });
});
