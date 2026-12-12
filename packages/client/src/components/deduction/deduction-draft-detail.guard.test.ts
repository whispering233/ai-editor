import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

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

describe("提升的接线", () => {
  it("在途闸门：`promoting` 时早退（antd 的 loading 之外的笭二道；不发第二次请求）", () => {
    expect(SOURCE).toContain(
      "if (draft === null || promoting || readOnly || promoteBlocked !== null) return;",
    );
  });

  it("在途只给 `loading`，不叠 `disabled`（两个入口同一口径）", () => {
    expect(SOURCE.match(/loading=\{promoting\}/g)).toHaveLength(2);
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