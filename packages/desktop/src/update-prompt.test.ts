// 「新版本已下载」按钮契约（`docs/design/50-desktop.md` §5.2 / §4.2「更新提示联动」）
//
// 守两件真机踩过的事：① 默认按钮与 Esc 必须是「稍后」（安装只能由用户显式发起）；
// ② 新增的「查看更新说明」是只读动作，绝不能落到安装分支。
import { describe, expect, it } from "vitest";
import { UPDATE_PROMPT_BUTTONS, UPDATE_PROMPT_DEFAULT_INDEX, updatePromptAction } from "./update-prompt.js";

describe("更新提示按钮契约", () => {
  it("三枚按钮顺序固定：安装 / 查看说明 / 稍后", () => {
    expect([...UPDATE_PROMPT_BUTTONS]).toEqual(["立即重启安装", "查看更新说明", "稍后"]);
  });

  it("默认按钮与 Esc 都指向「稍后」（末位派生，不写死索引）", () => {
    expect(UPDATE_PROMPT_BUTTONS[UPDATE_PROMPT_DEFAULT_INDEX]).toBe("稍后");
    expect(updatePromptAction(UPDATE_PROMPT_DEFAULT_INDEX)).toBe("later");
  });

  it("索引 → 动作逐一对上", () => {
    expect(updatePromptAction(0)).toBe("install");
    expect(updatePromptAction(1)).toBe("notes");
    expect(updatePromptAction(2)).toBe("later");
  });

  it("越界 / 意外值一律按「稍后」（不自动安装）", () => {
    for (const index of [-1, 3, 99, Number.NaN]) {
      expect(updatePromptAction(index)).toBe("later");
    }
  });
});