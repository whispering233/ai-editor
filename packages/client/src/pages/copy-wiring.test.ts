import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COPY_TWO_COLUMN_MIN_HEIGHT, COPY_TWO_COLUMN_MIN_WIDTH } from "../lib/copying";

const shared = readFileSync(new URL("./practice-detail-shared.tsx", import.meta.url), "utf8");
const practiceDetail = readFileSync(new URL("./PracticeDetail.tsx", import.meta.url), "utf8");
const session = readFileSync(new URL("./CopySession.tsx", import.meta.url), "utf8");
const transcript = readFileSync(
  new URL("../components/copying/copy-transcript.tsx", import.meta.url),
  "utf8",
);
const typingArea = readFileSync(
  new URL("../components/copying/copy-typing-area.tsx", import.meta.url),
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

  it("抄写页双栏：外层 @container 与内层查询分挂两元素，阈值与最小高度用常量同值字面量", () => {
    expect(session).toContain("@container");
    expect(session).toContain(`@min-[${COPY_TWO_COLUMN_MIN_WIDTH}px]:flex-row`);
    expect(session).toContain(`min-h-[${COPY_TWO_COLUMN_MIN_HEIGHT}px]`);
    const containerTag = session.match(/<div[^>]*@container[^>]*>/)?.[0] ?? "";
    expect(containerTag).not.toContain("@min-");
    expect(containerTag).not.toContain("min-h-[");
    expect(session).toContain("<CopyTranscript");
    expect(session).toContain("<CopyTypingArea");
    expect(session).not.toContain("localStorage");
    expect(session).not.toContain("scrollIntoView");
    expect(session).not.toContain("ResizeHandle");
    expect(session).not.toContain("onMouseDown");
  });

  it("左栏范文：只读无输入控件与隐藏 textarea，仅滚动自身容器把当前字带入视区", () => {
    expect(transcript).not.toContain("<textarea");
    expect(transcript).not.toContain("onInput");
    expect(transcript).not.toContain("onChange");
    expect(transcript).not.toContain("onKeyDown");
    expect(transcript).not.toContain("onComposition");
    expect(transcript).not.toContain("scrollIntoView");
    expect(transcript).toContain("scrollTop");
    expect(transcript).toContain('aria-label="抄写范文"');
    expect(transcript).toContain('role="region"');
    expect(transcript).toContain("caption-text");
    expect(transcript).toContain("select-none");
    expect(transcript).toContain("toWritingCssVars");
    expect(transcript).toContain('backgroundColor: "var(--paper-bg, var(--background))"');
  });

  it("右栏打字区：可见 Input.TextArea + 派生文本 + IME 组合与输入拦截接线", () => {
    expect(typingArea).toContain("Input.TextArea");
    expect(typingArea).toContain('variant="borderless"');
    expect(typingArea).toContain('aria-label="抄写输入"');
    expect(typingArea).toContain("copyTypedText");
    expect(typingArea).toContain("copyTypedText(state, transcript)");
    expect(typingArea).toContain("copyTypedText(nextState, transcript)");
    expect(typingArea).toContain("value={display}");
    expect(typingArea).toContain("onBeforeInput={handleBeforeInput}");
    expect(typingArea).toContain("onChange={handleChange}");
    expect(typingArea).toContain("onCompositionStart={handleCompositionStart}");
    expect(typingArea).toContain("onCompositionEnd={handleCompositionEnd}");
    expect(typingArea).toContain("onKeyDown={handleKeyDown}");
    expect(typingArea).toContain("onPaste={(event) => event.preventDefault()}");
    expect(typingArea).toContain("onCut={(event) => event.preventDefault()}");
    expect(typingArea).toContain("onDrop={(event) => event.preventDefault()}");
    expect(typingArea).toContain("isBlockedCopyInputType");
    expect(typingArea).toContain("copyKeyDownEvent");
    expect(typingArea).toContain("copyCompositionEnd");
    expect(typingArea).toContain("clearCopyCompositionSuppression");
    expect(typingArea).toContain("setDisplay(event.target.value)");
    expect(typingArea).toContain("writeDerived(stateRef.current)");
    expect(typingArea).toContain("setSelectionRange");
    expect(typingArea).toContain("scrollTop = input.scrollHeight");
    expect(typingArea).toContain("toWritingCssVars");
    expect(typingArea).toContain('backgroundColor: "var(--paper-bg, var(--background))"');
    expect(typingArea).toContain("caption-text");
    expect(typingArea).toContain(">打字区</div>");
    expect(typingArea).not.toContain("autoSize");
    expect(typingArea).not.toContain("scrollIntoView");
    expect(typingArea).not.toContain("localStorage");
    const textareaTag = typingArea.match(/<Input\.TextArea[\s\S]*?\/>/)?.[0] ?? "";
    expect(textareaTag).toContain("value={display}");
    expect(textareaTag).not.toContain("className=");
  });
});
