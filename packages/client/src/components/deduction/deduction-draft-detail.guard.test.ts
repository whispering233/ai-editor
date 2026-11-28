// 副大纲详情的「未保存守卫」与「提升接线」源码守卫（本文件是 `.test.ts`：不进 `pnpm typecheck`，可读源码与 node:fs）。
//
// 为什么要有：`dirty → 离开先确认` 与「提升只发一次请求 / 成功后不自动跳转」都是行为契约，
// 但仓内无 jsdom，没法驱动「点 rail / 后退 / 连点两下」。能断言的是：
// ① dirty 判定（`lib/deduction-draft.test.ts` 的 `deductionDraftDirty`）；
// ② **注册点**——必须是持有脏表单的叶子组件，且必须走唯一入口 `useUnsavedGuard`
//（`design-discipline.test.ts` 的 `unsaved-guard-shell` 只管「不得直连旧两 hook」，不管「有没有注册」）；
// ③ 提升的在途闸门与「不跳转」——源码级锁（SSR 只能看到 `loading` 输出，看不到第二次点击）。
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

describe("提升的接线（K10）", () => {
  it("在途闸门：`promoting` 时早退（antd 的 loading 之外的笭二道；不发第二次请求）", () => {
    expect(SOURCE).toContain(
      "if (draft === null || promoting || readOnly || promoteBlocked !== null) return;",
    );
  });

  it("在途只给 `loading`，不叠 `disabled`（两个入口同一口径）", () => {
    expect(SOURCE.match(/loading=\{promoting\}/g)).toHaveLength(2);
    // 禁用只由「已提升 / 起点失效 / 详情未到」决定，不得把在途态塞进 disabled
    expect(SOURCE).not.toContain("disabled={promoting}");
    expect(SOURCE).not.toContain("disabled={promoting ||");
  });

  it("先后：二次确认（纯追加文案）在请求之前；失败只落错误条（不硬改只读态）", () => {
    const confirmAt = SOURCE.indexOf("PROMOTE_CONFIRM");
    const requestAt = SOURCE.indexOf("await promoteDeductionDraft(draftId)");
    expect(confirmAt).toBeGreaterThan(-1);
    expect(requestAt).toBeGreaterThan(confirmAt);
    expect(SOURCE).toContain("setPromoteError(promoteFailure(err))");
  });

  it("成功后会重拉 draft 与大纲树（只读态 / 章号都从服务端事实源来）", () => {
    expect(SOURCE).toContain("await load();");
    expect(SOURCE).toContain('loadOutline({ withMetadata: false })');
  });

  it("不自动跳转（结果条在页内，用户可能要回去再推一条）", () => {
    expect(SOURCE).not.toContain("navigate(");
  });
});