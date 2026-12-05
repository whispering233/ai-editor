// 普通左键判定（导航守卫的判据单源）：真值表。
// 调用点为什么必须早退：修饰键 / 中键是用户明确要开新标签页，拦下来既夺走原生行为、又白弹一次确认。
import { describe, expect, it } from "vitest";
import { isPlainLeftClick, type PlainLeftClickEvent } from "./click";

const base: PlainLeftClickEvent = {
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
};

describe("isPlainLeftClick", () => {
  it("普通左键 → true", () => {
    expect(isPlainLeftClick(base)).toBe(true);
  });

  it.each<[string, PlainLeftClickEvent]>([
    ["中键", { ...base, button: 1 }],
    ["右键", { ...base, button: 2 }],
    ["Cmd / Meta", { ...base, metaKey: true }],
    ["Ctrl", { ...base, ctrlKey: true }],
    ["Shift", { ...base, shiftKey: true }],
    ["Alt", { ...base, altKey: true }],
    ["Ctrl + Shift", { ...base, ctrlKey: true, shiftKey: true }],
  ])("%s → false", (_name, event) => {
    expect(isPlainLeftClick(event)).toBe(false);
  });
});