// 行内补全的客户端纯函数（契约见 docs/design/90-inline-completion.md §4 / §5）
import { describe, expect, it } from "vitest";
import { INLINE_SUGGESTION_BEFORE_CHARS, MAX_INLINE_SUGGESTION_CHARS } from "@whispering233/ai-editor-shared";
import {
  acceptableSuggestion,
  buildInlineSuggestionBody,
  clampBeforeCursor,
  consumeAcceptance,
  createSuggestionAccumulator,
  isInlineSuggestionTrigger,
  textDeltaOfFrame,
} from "./inline-suggestion";

const baseKey = { key: "Enter", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

describe("触发键", () => {
  it("Ctrl/Cmd+Enter 触发；Ctrl+Space 不参与（中文输入法中英切换）", () => {
    expect(isInlineSuggestionTrigger({ ...baseKey, ctrlKey: true })).toBe(true);
    expect(isInlineSuggestionTrigger({ ...baseKey, metaKey: true })).toBe(true);
    expect(isInlineSuggestionTrigger(baseKey)).toBe(false);
    expect(isInlineSuggestionTrigger({ ...baseKey, ctrlKey: true, altKey: true })).toBe(false);
    expect(isInlineSuggestionTrigger({ ...baseKey, ctrlKey: true, shiftKey: true })).toBe(false);
    expect(isInlineSuggestionTrigger({ ...baseKey, key: " ", ctrlKey: true })).toBe(false);
  });

  it("输入法组合态不触发（Enter 是在确认候选）", () => {
    expect(isInlineSuggestionTrigger({ ...baseKey, ctrlKey: true, isComposing: true })).toBe(false);
  });
});

describe("请求体", () => {
  it("光标前文本留尾裁到上界", () => {
    const long = "早".repeat(INLINE_SUGGESTION_BEFORE_CHARS) + "近";
    const clamped = clampBeforeCursor(long);
    expect(clamped.length).toBe(INLINE_SUGGESTION_BEFORE_CHARS);
    expect(clamped.endsWith("近")).toBe(true); // 留尾：越靠近光标越重要

    const body = buildInlineSuggestionBody("ch-1", long);
    expect(body.context.completion.chapter_id).toBe("ch-1");
    expect(body.context.completion.before_cursor.length).toBe(INLINE_SUGGESTION_BEFORE_CHARS);
  });
});

describe("流式累积", () => {
  it("显示即裁：越过换行 / 字面上限后不再增长，且给出中止信号", () => {
    const acc = createSuggestionAccumulator();
    expect(acc.push("他推开门。")).toEqual({ text: "他推开门。", abort: false });
    const crossed = acc.push("\n门后有人。");
    expect(crossed.abort).toBe(true);
    expect(crossed.text).not.toContain("\n");
    expect(crossed.text).toBe("他推开门。");
  });

  it("纯空白 / 空串不可采纳", () => {
    expect(acceptableSuggestion("")).toBeNull();
    expect(acceptableSuggestion("   ")).toBeNull();
    expect(acceptableSuggestion("他推开门。")).toBe("他推开门。");
  });
});

describe("帧解析", () => {
  it("只认正文增量（思维链增量 / 其它帧 → null）", () => {
    expect(textDeltaOfFrame({ assistantMessageEvent: { type: "text_delta", delta: "他" } })).toBe("他");
    expect(textDeltaOfFrame({ assistantMessageEvent: { type: "thinking_delta", delta: "想" } })).toBeNull();
    expect(textDeltaOfFrame({})).toBeNull();
    expect(textDeltaOfFrame(null)).toBeNull();
  });

  it("上限是输出上界（不是光标前上界）", () => {
    expect(MAX_INLINE_SUGGESTION_CHARS).toBeLessThan(INLINE_SUGGESTION_BEFORE_CHARS);
  });
});

describe("采纳抑制的记账", () => {
  it("没有额度时原样入账", () => {
    expect(consumeAcceptance(0, 37)).toEqual({ countable: 37, remaining: 0 });
  });

  it("额度覆盖整笔增量：不计入，额度递减", () => {
    expect(consumeAcceptance(158, 41)).toEqual({ countable: 0, remaining: 117 });
    expect(consumeAcceptance(117, 113)).toEqual({ countable: 0, remaining: 4 });
  });

  it("额度刚好用尽", () => {
    expect(consumeAcceptance(158, 158)).toEqual({ countable: 0, remaining: 0 });
  });

  it("增量大于额度：只豁免额度那部分，余额照常计入", () => {
    expect(consumeAcceptance(10, 25)).toEqual({ countable: 15, remaining: 0 });
  });

  it("删除原样放行且不消耗额度（否则额度自己变大、删除被吞）", () => {
    expect(consumeAcceptance(40, -6)).toEqual({ countable: -6, remaining: 40 });
    expect(consumeAcceptance(40, 0)).toEqual({ countable: 0, remaining: 40 });
  });

  it("一次采纳被拆成多笔增量也扣得干净（实测 158 = 41 + 113）", () => {
    const first = consumeAcceptance(158, 41);
    const second = consumeAcceptance(first.remaining, 113);
    expect(first.countable + second.countable).toBe(0);
    expect(second.remaining).toBe(4);
  });
});
