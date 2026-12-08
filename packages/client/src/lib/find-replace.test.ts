// 章内查找的纯逻辑单测（契约 = docs/design/97-find-replace.md §2–§3）。
// 只覆盖可判定的判定与匹配：DOM / 装饰行为由浏览器核对（仓内无 jsdom）。
import { describe, expect, it } from "vitest";
import {
  clampQuery,
  FIND_MAX_MATCHES,
  FIND_MAX_QUERY_CHARS,
  findMatches,
  isEditorTarget,
  isFindShortcut,
  nextMatchIndex,
} from "./find-replace";

/** 结构化 closest：模拟 `.bn-container` 命中 / 未命中 */
function targetIn(matches: boolean): { closest: (selector: string) => object | null } {
  return { closest: (selector) => (matches && selector === ".bn-container" ? {} : null) };
}

describe("isEditorTarget：接管面只认块编辑器", () => {
  it("命中 .bn-container 为真；null / 无命中为假", () => {
    expect(isEditorTarget(targetIn(true))).toBe(true);
    expect(isEditorTarget(targetIn(false))).toBe(false);
    expect(isEditorTarget(null)).toBe(false);
    expect(isEditorTarget(undefined)).toBe(false);
  });
});

describe("isFindShortcut：Ctrl/Cmd + F，且焦点在编辑器内", () => {
  const base = { key: "f", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

  it("Ctrl 与 Meta 都算；编辑器外的 Ctrl+F 不接管（放行浏览器查找）", () => {
    expect(isFindShortcut({ ...base, ctrlKey: true, target: targetIn(true) })).toBe(true);
    expect(isFindShortcut({ ...base, metaKey: true, target: targetIn(true) })).toBe(true);
    expect(isFindShortcut({ ...base, ctrlKey: true, target: targetIn(false) })).toBe(false);
  });

  it("Alt / Shift 组合、其它主键、大小写变体", () => {
    expect(isFindShortcut({ ...base, ctrlKey: true, altKey: true, target: targetIn(true) })).toBe(false);
    expect(isFindShortcut({ ...base, ctrlKey: true, shiftKey: true, target: targetIn(true) })).toBe(false);
    expect(isFindShortcut({ ...base, key: "k", ctrlKey: true, target: targetIn(true) })).toBe(false);
    expect(isFindShortcut({ ...base, key: "F", ctrlKey: true, target: targetIn(true) })).toBe(true);
  });
});

describe("findMatches：块内纯文本匹配", () => {
  it("按出现顺序、不重叠；中文与大小写两态", () => {
    expect(findMatches("abc ABC abc", "abc")).toEqual([
      { from: 0, to: 3 },
      { from: 4, to: 7 },
      { from: 8, to: 11 },
    ]);
    expect(findMatches("abc ABC abc", "abc", { caseSensitive: true })).toEqual([
      { from: 0, to: 3 },
      { from: 8, to: 11 },
    ]);
    expect(findMatches("风灌进来，风又走了", "风")).toEqual([
      { from: 0, to: 1 },
      { from: 5, to: 6 },
    ]);
  });

  it("不重叠：aaa 里查 aa 只有一处", () => {
    expect(findMatches("aaa", "aa")).toEqual([{ from: 0, to: 2 }]);
  });

  it("正则元字符按字面量处理", () => {
    expect(findMatches("a.b axb", "a.b")).toEqual([{ from: 0, to: 3 }]);
    expect(findMatches("(测试) [x] *y*", "[x]")).toEqual([{ from: 5, to: 8 }]);
  });

  it("空查询 / 空文本 = 零命中；超上限截断", () => {
    expect(findMatches("", "a")).toEqual([]);
    expect(findMatches("abc", "")).toEqual([]);
    const many = "a".repeat(FIND_MAX_MATCHES + 5);
    expect(findMatches(many, "a")).toHaveLength(FIND_MAX_MATCHES);
  });

  it("clampQuery：只按上限截断，不 trim", () => {
    expect(clampQuery("  风  ")).toBe("  风  ");
    expect(clampQuery("x".repeat(FIND_MAX_QUERY_CHARS + 10))).toHaveLength(FIND_MAX_QUERY_CHARS);
  });
});

describe("nextMatchIndex：循环取下一处", () => {
  it("前后循环；越界 / 未选回落首尾", () => {
    expect(nextMatchIndex(0, 3, 1)).toBe(1);
    expect(nextMatchIndex(2, 3, 1)).toBe(0);
    expect(nextMatchIndex(0, 3, -1)).toBe(2);
    expect(nextMatchIndex(-1, 3, 1)).toBe(0);
    expect(nextMatchIndex(-1, 3, -1)).toBe(2);
    expect(nextMatchIndex(9, 3, 1)).toBe(0);
  });

  it("无命中返回 -1", () => {
    expect(nextMatchIndex(0, 0, 1)).toBe(-1);
    expect(nextMatchIndex(-1, 0, -1)).toBe(-1);
  });
});
