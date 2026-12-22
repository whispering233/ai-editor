import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const shared = readFileSync(new URL("./practice-detail-shared.tsx", import.meta.url), "utf8");
const practiceDetail = readFileSync(new URL("./PracticeDetail.tsx", import.meta.url), "utf8");
const session = readFileSync(new URL("./CopySession.tsx", import.meta.url), "utf8");
const transcript = readFileSync(
  new URL("../components/copying/copy-transcript.tsx", import.meta.url),
  "utf8",
);

describe("接线守卫（源码扫描）", () => {
  it("范文样本详情页头动作：抄写在删除左侧（删除恒最右），且删除前清理本机抄写条目", () => {
    const copyIndex = practiceDetail.indexOf("<CopyEntryLink");
    const actionIndex = practiceDetail.indexOf("{action}", copyIndex);
    expect(copyIndex).toBeGreaterThan(-1);
    expect(actionIndex).toBeGreaterThan(copyIndex);
    const cleanIndex = practiceDetail.indexOf("deleteCopySampleProgress(projectId, id)");
    const deleteIndex = practiceDetail.indexOf("return deletePracticeSample(id)");
    expect(cleanIndex).toBeGreaterThan(-1);
    expect(deleteIndex).toBeGreaterThan(cleanIndex);
    expect(shared).toContain("renderHeader({ detail, action, unsaved, confirmDiscardDraft })");
    expect(practiceDetail).toContain("isPlainLeftClick(event)");
    expect(practiceDetail).toContain("confirmDiscard()");
  });

  it("抄写页：确认框走全局 confirm、重置只清本轮、无离开守卫、不直接 fetch", () => {
    expect(session).toContain("useUiStore");
    expect(session).toContain(".confirm(copyResetConfirmOptions(");
    expect(session).toContain("resetCopySessionState(current)");
    expect(session).toContain("getPracticeSample(sampleId)");
    expect(session).not.toContain("useUnsavedGuard");
    expect(session).not.toContain("fetch(");
  });

  it("隐藏输入框：拦截粘贴 / 拖放、组合事件去重、Backspace 走退格", () => {
    expect(transcript).toContain("onBeforeInput");
    expect(transcript).toContain("onCompositionStart");
    expect(transcript).toContain("onCompositionEnd");
    expect(transcript).toContain("isBlockedCopyInputType");
    expect(transcript).toContain("onPaste={(event) => event.preventDefault()}");
    expect(transcript).toContain("onDrop={(event) => event.preventDefault()}");
    expect(transcript).toContain("copyKeyDownEvent");
    expect(transcript).toContain("clearCopyCompositionSuppression");
    expect(transcript).toContain("scrollIntoView");
  });
});
