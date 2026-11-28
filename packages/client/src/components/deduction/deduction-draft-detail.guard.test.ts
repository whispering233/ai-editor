// 副大纲详情的「未保存守卫」源码守卫（本文件是 `.test.ts`：不进 `pnpm typecheck`，可读源码与 node:fs）。
//
// 为什么要有：`dirty → 离开先确认` 是行为契约，但仓内无 jsdom，没法驱动「点 rail / 后退」。
// 能断言的两半是：① dirty 判定（`lib/deduction-draft.test.ts` 的 `deductionDraftDirty`）；
// ② **注册点**——必须是持有脏表单的叶子组件，且必须走唯一入口 `useUnsavedGuard`
//（`design-discipline.test.ts` 的 `unsaved-guard-shell` 只管「不得直连旧两 hook」，不管「有没有注册」）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// 与 design-discipline 同写法：`import.meta.url` 取同目录文件，不依赖 vitest 的 cwd
const SOURCE = readFileSync(
  fileURLToPath(new URL("./deduction-draft-detail.tsx", import.meta.url)),
  "utf8",
);

describe("副大纲详情的未保存守卫注册", () => {
  it("叶子组件自注册（useUnsavedGuard 唯一入口）", () => {
    expect(SOURCE).toContain('from "@/hooks/use-unsaved-guard"');
    expect(SOURCE).toContain("useUnsavedGuard(dirty && !readOnly, confirmDiscard)");
  });

  it("不直连旧两 hook（同 design-discipline 的 unsaved-guard-shell，这里就近再锁一次）", () => {
    expect(SOURCE).not.toContain("useLeaveGuard(");
    expect(SOURCE).not.toContain("useBackGuard(");
  });

  it("确认文案走 ui store 的 confirm（全站同一问法），并说明会丢失编辑", () => {
    expect(SOURCE).toContain("useUiStore.getState().confirm({");
    expect(SOURCE).toContain("离开后将丢失");
  });
});