// 练习 / 自由练习写稿页的草稿守卫接线（源码扫描）
//
// 为什么用源码扫描：仓内无 jsdom，容器渲不出来、点击也发不出去（同 `free-pages.test.ts` 的手法）。
// 钉三件事：① 两页都注册全站离开守卫；② dirty 同时含「编辑中」与「保存中」；③ hook 在早退之前
// （`PromptOverrideCard` 那次整页崩溃就是 hook 落在 `if` 之后，SSR 走查看不出来）。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const practice = readFileSync(new URL("./PracticeDetail.tsx", import.meta.url), "utf8");
const free = readFileSync(new URL("./FreeDetail.tsx", import.meta.url), "utf8");

const PAGES = [
  { name: "PracticeDetail", source: practice, earlyReturn: "if (missing) return <PracticeSampleMissing />;" },
  { name: "FreeDetail", source: free, earlyReturn: "if (missing) return <FreePieceMissing />;" },
] as const;

describe.each(PAGES)("$name 的草稿守卫", ({ source, earlyReturn }) => {
  it("注册全站离开守卫，dirty 覆盖 pending 与 saving", () => {
    expect(source).toContain('const unsaved = saveState === "pending" || saveState === "saving";');
    expect(source).toContain("useUnsavedGuard(unsaved, confirmDiscardDraft);");
    expect(source).toContain('from "../hooks/use-unsaved-guard"');
  });

  it("放弃确认走全局 confirm（不新造弹窗），文案说明后果", () => {
    expect(source).toContain("useUiStore.getState().confirm({");
    expect(source).toContain("离开后将丢失");
  });

  it("hook 在早退之前（hooks 顺序不得依赖首帧数据）", () => {
    const hook = source.indexOf("useUnsavedGuard(unsaved, confirmDiscardDraft);");
    const early = source.indexOf(earlyReturn);
    expect(hook).toBeGreaterThan(-1);
    expect(early).toBeGreaterThan(-1);
    expect(hook).toBeLessThan(early);
  });
});
