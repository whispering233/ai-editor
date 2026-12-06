// 命令面板纯逻辑测试：快捷键判定 + 行装配 + 分组 + AppShell 接线（源码扫描）。
// 契约 = DESIGN.md §Components「command-palette」/ docs/api/170-api-search.md。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildPaletteRows,
  groupPaletteRows,
  isCommandPaletteShortcut,
  PALETTE_GROUP_LIMIT,
} from "./command-palette";
import { entityDetailPath } from "./entity-paths";
import type { OutlineSearchHit } from "./outline-search";

const NOT_EDITABLE = { closest: () => null };
const EDITABLE = { closest: () => ({}) };

function keyEvent(overrides: Partial<Parameters<typeof isCommandPaletteShortcut>[0]> = {}) {
  return {
    key: "k",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: NOT_EDITABLE,
    ...overrides,
  };
}

function structureHit(
  id: string,
  type: OutlineSearchHit["type"],
  field: OutlineSearchHit["field"] = "title",
): OutlineSearchHit {
  return { id, type, title: `节点${id}`, field, path: [id] };
}

describe("isCommandPaletteShortcut", () => {
  it("Ctrl+K / Cmd+K 命中；其余修饰组合不命中", () => {
    expect(isCommandPaletteShortcut(keyEvent({ ctrlKey: true }))).toBe(true);
    expect(isCommandPaletteShortcut(keyEvent({ metaKey: true }))).toBe(true);
    expect(isCommandPaletteShortcut(keyEvent({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isCommandPaletteShortcut(keyEvent({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(isCommandPaletteShortcut(keyEvent({ ctrlKey: true, key: "j" }))).toBe(false);
    expect(isCommandPaletteShortcut(keyEvent())).toBe(false);
  });

  it("可编辑区不抢键（输入框 / 文本域 / contenteditable 同口径）", () => {
    expect(isCommandPaletteShortcut(keyEvent({ ctrlKey: true, target: EDITABLE }))).toBe(false);
    expect(isCommandPaletteShortcut(keyEvent({ ctrlKey: true, target: null }))).toBe(true);
  });
});

describe("buildPaletteRows", () => {
  it("结构行：章 → 写作页，卷 / 场 → 大纲页；detail 按命中字段", () => {
    const rows = buildPaletteRows({
      structure: [structureHit("vol-1", "volume"), structureHit("ch-1", "chapter"), structureHit("sc-1", "scene", "summary")],
      chapters: [],
      entities: [],
    });
    expect(rows.map((row) => [row.key, row.path, row.detail])).toEqual([
      ["structure:vol-1", "/outline/vol-1", "标题命中"],
      ["structure:ch-1", "/writing/ch-1", "标题命中"],
      ["structure:sc-1", "/outline/sc-1", "摘要命中"],
    ]);
    expect(rows.map((row) => row.group)).toEqual(["structure", "structure", "structure"]);
  });

  it("正文行：章号 + 章名 + 片段，落写作页，无类型徽标", () => {
    const rows = buildPaletteRows({
      structure: [],
      chapters: [{ chapterId: "ch-9", title: "初入宗门", chapterNumber: 3, snippet: "…林轩推开门…" }],
      entities: [],
    });
    expect(rows).toEqual([
      {
        key: "chapter:ch-9",
        group: "chapter",
        label: "第3章 初入宗门",
        detail: "…林轩推开门…",
        path: "/writing/ch-9",
        badge: null,
      },
    ]);
  });

  it("实体行：落详情页（entityDetailPath 同源），带实体类型徽标", () => {
    const rows = buildPaletteRows({
      structure: [],
      chapters: [],
      entities: [{ type: "character", id: "char-1", name: "林轩" }],
    });
    expect(rows[0]?.path).toBe(entityDetailPath("character", "char-1"));
    expect(rows[0]?.badge).toEqual({ kind: "entity", type: "character" });
  });

  it("每组截前 PALETTE_GROUP_LIMIT 条（结构组本地命中可以更多）", () => {
    const many = Array.from({ length: PALETTE_GROUP_LIMIT + 3 }, (_, i) => structureHit(`n-${i}`, "chapter"));
    const rows = buildPaletteRows({ structure: many, chapters: [], entities: [] });
    expect(rows).toHaveLength(PALETTE_GROUP_LIMIT);
  });
});

describe("groupPaletteRows", () => {
  it("按结构 → 正文 → 创作要素分组；index 跨组连续（↑↓ 直接移动）", () => {
    const rows = buildPaletteRows({
      structure: [structureHit("vol-1", "volume")],
      chapters: [{ chapterId: "ch-1", title: "章一", chapterNumber: 1, snippet: "片段" }],
      entities: [{ type: "setting", id: "set-1", name: "宗门" }],
    });
    const grouped = groupPaletteRows(rows);
    expect(grouped.map((group) => group.label)).toEqual(["结构", "正文", "创作要素"]);
    expect(grouped.flatMap((group) => group.rows.map((entry) => entry.index))).toEqual([0, 1, 2]);
  });

  it("空组不渲染", () => {
    const grouped = groupPaletteRows(
      buildPaletteRows({
        structure: [],
        chapters: [],
        entities: [{ type: "character", id: "char-1", name: "林轩" }],
      }),
    );
    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.group).toBe("entity");
  });
});

describe("AppShell 接线（源码扫描）", () => {
  const source = readFileSync(fileURLToPath(new URL("../components/AppShell.tsx", import.meta.url)), "utf8");

  it("注册快捷键走判定单源，且只在小说工作区挂载面板", () => {
    expect(source).toContain("isCommandPaletteShortcut");
    expect(source).toContain('workspaceKind !== "novel"');
    expect(source).toContain('workspaceKind === "novel"');
    expect(source).toContain("<CommandPalette");
  });
});
