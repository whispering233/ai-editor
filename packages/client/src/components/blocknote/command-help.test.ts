import { describe, expect, it } from "vitest";
import { isAppleOS } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { commandHelpSections } from "./command-help";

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

  it("工具条条目含「保存」且带说明（卡 14.1：加按钮就补条目，同 DESIGN.md `command-help` 条）", () => {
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
