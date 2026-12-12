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
