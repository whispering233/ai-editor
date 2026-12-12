import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ZoomState } from "../../lib/desktop";
import { ZoomControl } from "./zoom-panel";

function render(state: ZoomState | null): string {
  return renderToString(<ZoomControl state={state} onStep={() => {}} />).replace(/<!--[^>]*-->/g, "");
}

function buttonTag(html: string, label: string): string {
  const match = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(html);
  expect(match).not.toBeNull();
  return match?.[0] ?? "";
}

const MID: ZoomState = { percent: 125, atMin: false, atMax: false, atDefault: false };

describe("ZoomControl · 读取态", () => {
  it("未读到状态时三个按钮全禁用，文案是「读取中…」", () => {
    const html = render(null);
    expect(html).toContain("读取中…");
    for (const label of ["缩小界面", "放大界面", "恢复 100%"]) expect(buttonTag(html, label)).toContain("disabled");
  });
});

describe("ZoomControl · 中间档", () => {
  it("显示当前百分比，三个按钮都可用", () => {
    const html = render(MID);
    expect(html).toContain("125%");
    expect(html).toContain('aria-live="polite"');
    for (const label of ["缩小界面", "放大界面", "恢复 100%"]) expect(buttonTag(html, label)).not.toContain("disabled");
  });
});

describe("ZoomControl · 端点", () => {
  it("最小档只禁用「缩小」", () => {
    const html = render({ ...MID, percent: 80, atMin: true });
    expect(buttonTag(html, "缩小界面")).toContain("disabled");
    expect(buttonTag(html, "放大界面")).not.toContain("disabled");
  });

  it("最大档只禁用「放大」", () => {
    const html = render({ ...MID, percent: 200, atMax: true });
    expect(buttonTag(html, "放大界面")).toContain("disabled");
    expect(buttonTag(html, "缩小界面")).not.toContain("disabled");
  });

  it("已在 100% 时「恢复 100%」禁用（atDefault 由主进程给，不在前端比对 100）", () => {
    const html = render({ percent: 100, atMin: false, atMax: false, atDefault: true });
    expect(html).toContain("100%");
    expect(buttonTag(html, "恢复 100%")).toContain("disabled");
  });
});
