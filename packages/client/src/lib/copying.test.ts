import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  COPY_TWO_COLUMN_MIN_HEIGHT,
  COPY_TWO_COLUMN_MIN_WIDTH,
  applyCopyBackspace,
  applyCopyInput,
  applyCopyInputToStore,
  buildCopyTranscript,
  copyAccuracyPercent,
  copyBlockRuns,
  copyCharStatus,
  copyCorrectChars,
  copyElapsedMs,
  copyProgressPercent,
  copySampleCompleted,
  copySampleStatus,
  copySessionRecord,
  copySpeedPerMinute,
  copyStoreSummary,
  copyTypedText,
  countedBit,
  createCopySessionState,
  effectiveChars,
  emptyCopyStore,
  ensureCopySample,
  localDateKey,
  parseCopyStore,
  removeCopySampleFromStore,
  resetCopySampleProgress,
  resetCopySessionState,
  serializeCopyStore,
  setCountedBit,
  totalCopyChars,
  todayCopyChars,
  type CopySampleRecord,
  type CopySessionState,
  type CopyStoreData,
} from "./copying";
import {
  INITIAL_COPY_INPUT_POLICY,
  clearCopyCompositionSuppression,
  copyCompositionEnd,
  copyCompositionStart,
  copyInputEvent,
  copyKeyDownEvent,
  isBlockedCopyInputType,
  isImeCopyKeyEvent,
} from "./copying-input";

function record(overrides: Partial<CopySampleRecord> = {}): CopySampleRecord {
  return { pos: 0, total: 0, counted: "", completions: 0, finished: false, ...overrides };
}

function stateOf(chars: string[], overrides: Partial<CopySampleRecord> = {}): CopySessionState {
  return createCopySessionState(record({ total: chars.length, ...overrides }), chars);
}

describe("有效字符与底稿结构", () => {
  it("空白 / 全角空格 / 换行自动跳过，标点与全半角按字面保留", () => {
    expect(effectiveChars("甲 乙\u3000丙\n丁\t戊，Ａ")).toEqual([
      "甲",
      "乙",
      "丙",
      "丁",
      "戊",
      "，",
      "Ａ",
    ]);
  });

  it("buildCopyTranscript：空白与换行按原样留在块里、有效字符有递增索引", () => {
    const data = buildCopyTranscript("  甲 乙\n丙");
    expect(data.chars).toEqual(["甲", "乙", "丙"]);
    expect(data.blocks).toHaveLength(2);
    expect(data.blocks[0].cells).toEqual([
      { char: " ", index: null },
      { char: " ", index: null },
      { char: "甲", index: 0 },
      { char: " ", index: null },
      { char: "乙", index: 1 },
    ]);
    expect(data.blocks[1].cells).toEqual([{ char: "丙", index: 2 }]);
  });

  it("连续相同状态的字符合并成一个渲染段（当前字不合并、空白单列）", () => {
    const data = buildCopyTranscript("甲乙丙 丁");
    const block = data.blocks[0];
    const pending = copyBlockRuns(block, data.chars, { pos: 0, wrong: {} });
    expect(pending).toEqual([
      { status: "current", text: "甲" },
      { status: "pending", text: "乙丙" },
      { status: "plain", text: " " },
      { status: "pending", text: "丁" },
    ]);
    const mixed = copyBlockRuns(block, data.chars, { pos: 2, wrong: { 0: "错" } });
    expect(mixed).toEqual([
      { status: "wrong", text: "甲" },
      { status: "correct", text: "乙" },
      { status: "current", text: "丙" },
      { status: "plain", text: " " },
      { status: "pending", text: "丁" },
    ]);
  });

  it("错字段保留范文原字，用户实际错字只由 copyTypedText 派生", () => {
    const data = buildCopyTranscript("甲 乙丙\n丁");
    const state = { pos: 2, wrong: { 1: "错" } };
    expect(copyBlockRuns(data.blocks[0], data.chars, state)).toEqual([
      { status: "correct", text: "甲" },
      { status: "plain", text: " " },
      { status: "wrong", text: "乙" },
      { status: "current", text: "丙" },
    ]);
    expect(copyTypedText(state, data)).toBe("甲错");
  });

  it("copyTypedText：只拼接已输入有效字符，段内空白跳过，跨段按当前字位置补齐换行；错位回显当轮错字", () => {
    const data = buildCopyTranscript("甲 乙\n丙");
    expect(copyTypedText({ pos: 2, wrong: {} }, data)).toBe("甲乙\n");
    expect(copyTypedText({ pos: 2, wrong: { 1: "错" } }, data)).toBe("甲错\n");
    expect(copyTypedText({ pos: 1, wrong: { 0: "错" } }, data)).toBe("错");
    expect(copyTypedText({ pos: 3, wrong: {} }, data)).toBe("甲乙\n丙");
    expect(copyTypedText({ pos: 0, wrong: {} }, data)).toBe("");
  });

  it("copyTypedText：刷新恢复的错位回退显示范文原字（本机记录不存错字）", () => {
    const data = buildCopyTranscript("甲乙丙丁");
    const restored = stateOf(data.chars, { pos: 3, counted: "101" });
    expect(restored.wrong).toEqual({ 1: "乙" });
    expect(copyTypedText(restored, data)).toBe("甲乙丙");
  });

  it("copyTypedText 段落自动换行：跨段边界在当前字进入下一段时先补换行，完成态不带尾随换行", () => {
    const data = buildCopyTranscript("甲\n乙");
    expect(copyTypedText({ pos: 1, wrong: {} }, data)).toBe("甲\n");
    expect(copyTypedText({ pos: 2, wrong: {} }, data)).toBe("甲\n乙");
    const trailingNewline = buildCopyTranscript("甲\n乙\n");
    expect(copyTypedText({ pos: 2, wrong: {} }, trailingNewline)).toBe("甲\n乙");
  });

  it("copyTypedText 段落自动换行：多空行按块号差补出多个换行", () => {
    const data = buildCopyTranscript("甲\n\n乙");
    expect(copyTypedText({ pos: 1, wrong: {} }, data)).toBe("甲\n\n");
    expect(copyTypedText({ pos: 2, wrong: {} }, data)).toBe("甲\n\n乙");
    const wider = buildCopyTranscript("甲乙\n\n\n丙丁");
    expect(copyTypedText({ pos: 2, wrong: {} }, wider)).toBe("甲乙\n\n\n");
    expect(copyTypedText({ pos: 3, wrong: {} }, wider)).toBe("甲乙\n\n\n丙");
  });

  it("copyTypedText 段落自动换行：首部空行不输出前导换行", () => {
    const data = buildCopyTranscript("\n\n甲\n乙");
    expect(copyTypedText({ pos: 0, wrong: {} }, data)).toBe("");
    expect(copyTypedText({ pos: 1, wrong: {} }, data)).toBe("甲\n");
    expect(copyTypedText({ pos: 2, wrong: {} }, data)).toBe("甲\n乙");
    const leadingOnly = buildCopyTranscript("\n甲");
    expect(copyTypedText({ pos: 1, wrong: {} }, leadingOnly)).toBe("甲");
  });

  it("copyTypedText 段落自动换行：跨段退格随位置回退，不残留多余换行", () => {
    const data = buildCopyTranscript("甲\n乙丙");
    expect(copyTypedText({ pos: 3, wrong: {} }, data)).toBe("甲\n乙丙");
    expect(copyTypedText({ pos: 2, wrong: {} }, data)).toBe("甲\n乙");
    expect(copyTypedText({ pos: 1, wrong: {} }, data)).toBe("甲\n");
    const long = buildCopyTranscript("甲乙\n丙丁");
    expect(copyTypedText({ pos: 4, wrong: {} }, long)).toBe("甲乙\n丙丁");
    expect(copyTypedText({ pos: 3, wrong: {} }, long)).toBe("甲乙\n丙");
    expect(copyTypedText({ pos: 2, wrong: {} }, long)).toBe("甲乙\n");
    const backToFirstBlock = buildCopyTranscript("甲乙\n丙");
    expect(copyTypedText({ pos: 2, wrong: {} }, backToFirstBlock)).toBe("甲乙\n");
    expect(copyTypedText({ pos: 1, wrong: {} }, backToFirstBlock)).toBe("甲");
  });

  it("copyTypedText 段落自动换行：段内空白跳过、错字回显与刷新回落范文原字", () => {
    const data = buildCopyTranscript("甲 乙\u3000丙\n丁 戊");
    expect(copyTypedText({ pos: 2, wrong: {} }, data)).toBe("甲乙");
    expect(copyTypedText({ pos: 3, wrong: {} }, data)).toBe("甲乙丙\n");
    expect(copyTypedText({ pos: 4, wrong: { 1: "错", 3: "戊" } }, data)).toBe("甲错丙\n戊");
    const restored = stateOf(data.chars, { pos: 4, counted: "1011" });
    expect(restored.wrong).toEqual({ 1: "乙" });
    expect(copyTypedText(restored, data)).toBe("甲乙丙\n丁");
  });

  it("copyTypedText 段落自动换行：pos 超过 total 钳制到 total，pos 为负或空范文返回空串", () => {
    const data = buildCopyTranscript("甲\n乙");
    expect(copyTypedText({ pos: 99, wrong: {} }, data)).toBe("甲\n乙");
    expect(copyTypedText({ pos: 2, wrong: {} }, data)).toBe("甲\n乙");
    expect(copyTypedText({ pos: -1, wrong: {} }, data)).toBe("");
    const empty = buildCopyTranscript("  \n  ");
    expect(copyTypedText({ pos: 3, wrong: {} }, empty)).toBe("");
  });

  it("双栏阈值常量与页面字面量同值，@container 与查询分挂两个元素", () => {
    expect(COPY_TWO_COLUMN_MIN_WIDTH).toBe(560);
    expect(COPY_TWO_COLUMN_MIN_HEIGHT).toBe(360);
    const source = readFileSync(new URL("../pages/CopySession.tsx", import.meta.url), "utf8");
    expect(source).toContain("@container");
    expect(source).toContain(`@min-[${COPY_TWO_COLUMN_MIN_WIDTH}px]:flex-row`);
    expect(source).toContain(`min-h-[${COPY_TWO_COLUMN_MIN_HEIGHT}px]`);
    const containerTag = source.match(/<div[^>]*@container[^>]*>/)?.[0] ?? "";
    expect(containerTag).not.toContain("@min-");
    expect(containerTag).not.toContain("min-h-[");
  });

  it("逐字状态：已抄对 / 已抄错 / 当前字 / 未抄", () => {
    const state = { pos: 2, wrong: { 1: "错" } } as Pick<CopySessionState, "pos" | "wrong">;
    expect(copyCharStatus(state, 0, 4)).toBe("correct");
    expect(copyCharStatus(state, 1, 4)).toBe("wrong");
    expect(copyCharStatus(state, 2, 4)).toBe("current");
    expect(copyCharStatus(state, 3, 4)).toBe("pending");
  });
});

describe("位图与按天字数", () => {
  it("setCountedBit / countedBit：补前导零与被计状态", () => {
    expect(setCountedBit("", 0)).toBe("1");
    expect(setCountedBit("", 2)).toBe("001");
    expect(setCountedBit("000", 1)).toBe("010");
    expect(setCountedBit("010", 1)).toBe("010");
    expect(countedBit("001", 2)).toBe(true);
    expect(countedBit("001", 0)).toBe(false);
    expect(countedBit("001", 9)).toBe(false);
  });

  it("本地日键按客户端本地时间 YYYY-MM-DD", () => {
    expect(localDateKey(new Date(2026, 9, 5, 23, 59, 59))).toBe("2026-10-05");
    expect(localDateKey(new Date(2026, 0, 1, 0, 0))).toBe("2026-01-01");
  });

  it("今日 / 累计字数只读 days 表值，坏值按 0", () => {
    const days = { "2026-10-05": 3, "2026-10-04": 5 };
    expect(todayCopyChars(days, "2026-10-05")).toBe(3);
    expect(todayCopyChars(days, "2026-10-03")).toBe(0);
    expect(totalCopyChars(days)).toBe(8);
    expect(copyStoreSummary({ ...emptyCopyStore(), days, completions: 2 }, "2026-10-05")).toEqual({
      todayChars: 3,
      totalChars: 8,
      completions: 2,
    });
  });
});

describe("applyCopyInput 宽容逐字校验", () => {
  const chars = ["甲", "乙", "丙"];

  it("抄对：推进 pos、记 by-day 字数、写入 counted 位图", () => {
    const initial = stateOf(chars);
    const result = applyCopyInput(initial, chars, "甲", 1000);
    expect(result.dayCharsAdded).toBe(1);
    expect(result.completionsAdded).toBe(0);
    expect(result.state.pos).toBe(1);
    expect(result.state.counted).toBe("1");
    expect(result.state.wrong).toEqual({});
    expect(result.state.errorCount).toBe(0);
    expect(result.state.inputCount).toBe(1);
    expect(result.state.correctCount).toBe(1);
    expect(result.state.startedAt).toBe(1000);
  });

  it("错字立即标错并继续前进：不计 day 字数、计错误次数与正确率", () => {
    const first = applyCopyInput(stateOf(chars), chars, "甲", 1000);
    const second = applyCopyInput(first.state, chars, "错", 2000);
    expect(second.dayCharsAdded).toBe(0);
    expect(second.state.pos).toBe(2);
    expect(second.state.wrong).toEqual({ 1: "错" });
    expect(second.state.counted).toBe("1");
    expect(second.state.errorCount).toBe(1);
    expect(second.state.inputCount).toBe(2);
    expect(second.state.correctCount).toBe(1);
    expect(copyAccuracyPercent(second.state)).toBe(50);
    expect(copyCorrectChars(second.state)).toBe(1);
  });

  it("全角 / 半角按字面判定不同", () => {
    const latin = ["A"];
    const result = applyCopyInput(stateOf(latin), latin, "Ａ", 1000);
    expect(result.state.pos).toBe(1);
    expect(result.state.errorCount).toBe(1);
    expect(result.dayCharsAdded).toBe(0);
    expect(result.state.wrong).toEqual({ 0: "Ａ" });
  });

  it("空白与换行自动跳过（不改状态、不计数、不启动计时）", () => {
    const initial = stateOf(chars);
    const result = applyCopyInput(initial, chars, " \n\u3000\t", 1000);
    expect(result.state).toBe(initial);
    expect(result.dayCharsAdded).toBe(0);
  });

  it("一次提交多个字（输入法上屏）按有效字逐个推进并可跨过完成边界", () => {
    const result = applyCopyInput(stateOf(chars), chars, "甲乙丙", 1000);
    expect(result.state.pos).toBe(3);
    expect(result.dayCharsAdded).toBe(3);
    expect(result.completionsAdded).toBe(1);
    expect(result.state.counted).toBe("111");
    expect(result.state.finished).toBe(true);
    expect(result.state.completions).toBe(1);
  });

  it("超过 total 的输入不再推进（重复提交无副作用）", () => {
    const done = applyCopyInput(stateOf(chars), chars, "甲乙丙", 1000).state;
    const again = applyCopyInput(done, chars, "丁", 2000);
    expect(again.state).toBe(done);
    expect(again.completionsAdded).toBe(0);
  });
});

describe("退格与同一位置不重复计字数", () => {
  const chars = ["甲", "乙"];

  it("退格回退上一个有效字符并移除该位错误，不扣错误数 / 已计位", () => {
    const wrong = applyCopyInput(stateOf(chars), chars, "错", 1000).state;
    const back = applyCopyBackspace(wrong);
    expect(back.pos).toBe(0);
    expect(back.wrong).toEqual({});
    expect(back.errorCount).toBe(1);
    expect(back.inputCount).toBe(1);
    const atZero = applyCopyBackspace(back);
    expect(atZero).toBe(back);
  });

  it("抄对 → 退格 → 再抄对：同一位置不重复计 day 字数（凭 counted）", () => {
    const first = applyCopyInput(stateOf(chars), chars, "甲", 1000);
    const back = applyCopyBackspace(first.state);
    const again = applyCopyInput(back, chars, "甲", 2000);
    expect(again.dayCharsAdded).toBe(0);
    expect(again.state.counted).toBe("1");
    expect(again.state.pos).toBe(1);
  });

  it("错 → 退格 → 改对：补记该位字数，错误数保留", () => {
    const wrong = applyCopyInput(stateOf(chars), chars, "错", 1000);
    const back = applyCopyBackspace(wrong.state);
    const fixed = applyCopyInput(back, chars, "甲", 2000);
    expect(fixed.dayCharsAdded).toBe(1);
    expect(fixed.state.counted).toBe("1");
    expect(fixed.state.errorCount).toBe(1);
    expect(fixed.state.correctCount).toBe(1);
    expect(fixed.state.inputCount).toBe(2);
    expect(copyAccuracyPercent(fixed.state)).toBe(50);
  });
});

describe("完成次数跃迁与重置", () => {
  const chars = ["甲", "乙"];

  it("到达末尾 +1 完成次数并置 finished；重进 / 退格再走完不重复计", () => {
    const half = applyCopyInput(stateOf(chars), chars, "甲", 1000).state;
    const complete = applyCopyInput(half, chars, "乙", 2000);
    expect(complete.completionsAdded).toBe(1);
    expect(complete.state.finished).toBe(true);
    expect(complete.state.completions).toBe(1);
    const reloaded = createCopySessionState(
      copySessionRecord({ ...complete.state }),
      chars,
    );
    expect(copySampleCompleted(copySessionRecord(reloaded))).toBe(true);
    const afterBackspace = applyCopyBackspace(complete.state);
    expect(afterBackspace.finished).toBe(true);
    const redo = applyCopyInput(afterBackspace, chars, "乙", 3000);
    expect(redo.completionsAdded).toBe(0);
    expect(redo.state.finished).toBe(true);
    expect(redo.state.completions).toBe(1);
  });

  it("重置清空 pos / counted / finished / 本轮指标，不清完成次数与按天字数", () => {
    const charsWithMistake = ["甲", "乙"];
    const complete = applyCopyInput(stateOf(charsWithMistake), charsWithMistake, "甲乙", 1000).state;
    const reset = resetCopySessionState(complete);
    expect(reset.pos).toBe(0);
    expect(reset.counted).toBe("");
    expect(reset.finished).toBe(false);
    expect(reset.wrong).toEqual({});
    expect(reset.completions).toBe(1);
    expect(reset.startedAt).toBeNull();
    expect(reset.errorCount).toBe(0);
    const redo = applyCopyInput(reset, charsWithMistake, "甲乙", 2000);
    expect(redo.completionsAdded).toBe(1);
    expect(redo.state.completions).toBe(2);
    expect(redo.dayCharsAdded).toBe(2);
  });

  it("重置不清 store 的 days 与全局 completions", () => {
    const store: CopyStoreData = {
      days: { "2026-10-05": 4 },
      completions: 2,
      samples: { s1: { pos: 2, total: 2, counted: "11", completions: 2, finished: true } },
    };
    const next = resetCopySampleProgress(store, "s1");
    expect(next.days).toEqual({ "2026-10-05": 4 });
    expect(next.completions).toBe(2);
    expect(next.samples.s1).toEqual({
      pos: 0,
      total: 2,
      counted: "",
      completions: 2,
      finished: false,
    });
  });
});

describe("实时指标", () => {
  it("用时首次输入起算、完成后冻结；0 用时速度为 0", () => {
    const chars = ["甲", "乙"];
    const initial = stateOf(chars);
    expect(copyElapsedMs(initial, 5000)).toBe(0);
    const first = applyCopyInput(initial, chars, "甲", 1000);
    expect(copyElapsedMs(first.state, 61000)).toBe(60000);
    expect(copySpeedPerMinute(first.state, 61000)).toBe(1);
    expect(copySpeedPerMinute(first.state, 1000)).toBe(0);
    const done = applyCopyInput(first.state, chars, "乙", 61000);
    expect(copyElapsedMs(done.state, 999999)).toBe(60000);
    expect(copySpeedPerMinute(done.state, 999999)).toBe(2);
  });

  it("正确率 = 正确上屏次数 / 总有效上屏次数（无输入为 0）", () => {
    const chars = ["甲", "乙", "丙"];
    expect(copyAccuracyPercent(stateOf(chars))).toBe(0);
    const s = applyCopyInput(stateOf(chars), chars, "甲", 1000).state;
    const s2 = applyCopyInput(s, chars, "丙", 2000).state;
    expect(s2.inputCount).toBe(2);
    expect(s2.correctCount).toBe(1);
    expect(copyAccuracyPercent(s2)).toBe(50);
    expect(copyCorrectChars(s2)).toBe(1);
  });

  it("进度百分比向下取整且封顶 0–100", () => {
    expect(copyProgressPercent(0, 0)).toBe(0);
    expect(copyProgressPercent(1, 3)).toBe(33);
    expect(copyProgressPercent(2, 3)).toBe(66);
    expect(copyProgressPercent(3, 3)).toBe(100);
    expect(copyProgressPercent(9, 3)).toBe(100);
  });

  it("抄写状态：无记录 / 0 进度 = 未开始，有进度 = 抄写中，走完 = 已完成", () => {
    expect(copySampleStatus(undefined)).toBe("未开始");
    expect(copySampleStatus(record({ pos: 0, total: 5 }))).toBe("未开始");
    expect(copySampleStatus(record({ pos: 2, total: 5 }))).toBe("抄写中");
    expect(copySampleStatus(record({ pos: 5, total: 5 }))).toBe("已完成");
    expect(copySampleCompleted(record({ pos: 5, total: 5 }))).toBe(true);
    expect(copySampleCompleted(record({ pos: 0, total: 0 }))).toBe(false);
  });
});

describe("断点恢复与 store 纯函数", () => {
  it("从记录恢复：counted 位图还原未计位为错字，已计位为抄对", () => {
    const chars = ["甲", "乙", "丙", "丁"];
    const state = stateOf(chars, { pos: 3, counted: "101" });
    expect(state.wrong).toEqual({ 1: "乙" });
    expect(copyCharStatus(state, 0, chars.length)).toBe("correct");
    expect(copyCharStatus(state, 1, chars.length)).toBe("wrong");
    expect(copyCharStatus(state, 2, chars.length)).toBe("correct");
    expect(copyCharStatus(state, 3, chars.length)).toBe("current");
  });

  it("首次进入写入 total，已存在时夹逼 pos 与 counted 长度", () => {
    const empty = emptyCopyStore();
    const first = ensureCopySample(empty, "s1", ["甲", "乙", "丙"]);
    expect(first.changed).toBe(true);
    expect(first.record).toEqual({
      pos: 0,
      total: 3,
      counted: "",
      completions: 0,
      finished: false,
    });
    const again = ensureCopySample(first.store, "s1", ["甲", "乙", "丙"]);
    expect(again.changed).toBe(false);
    expect(again.store).toBe(first.store);
    const clamped = ensureCopySample(
      {
        days: {},
        completions: 0,
        samples: { s1: { pos: 9, total: 9, counted: "111111111", completions: 1, finished: true } },
      },
      "s1",
      ["甲", "乙"],
    );
    expect(clamped.record).toEqual({
      pos: 2,
      total: 2,
      counted: "11",
      completions: 1,
      finished: true,
    });
  });

  it("applyCopyInputToStore 同步样本记录、按天字数与全局完成次数", () => {
    const chars = ["甲", "乙"];
    const store = ensureCopySample(emptyCopyStore(), "s1", chars).store;
    const result = applyCopyInput(stateOf(chars), chars, "甲乙", 1000);
    const next = applyCopyInputToStore(store, "s1", result, "2026-10-05");
    expect(next.days).toEqual({ "2026-10-05": 2 });
    expect(next.completions).toBe(1);
    expect(next.samples.s1).toEqual({
      pos: 2,
      total: 2,
      counted: "11",
      completions: 1,
      finished: true,
    });
  });

  it("删除样本清理该样本条目，不回收 days 与全局 completions", () => {
    const store: CopyStoreData = {
      days: { "2026-10-05": 7 },
      completions: 3,
      samples: {
        s1: { pos: 2, total: 4, counted: "11", completions: 1, finished: false },
        s2: { pos: 1, total: 3, counted: "1", completions: 0, finished: false },
      },
    };
    const next = removeCopySampleFromStore(store, "s1");
    expect(next.samples).toEqual({ s2: store.samples.s2 });
    expect(next.days).toEqual(store.days);
    expect(next.completions).toBe(3);
    expect(removeCopySampleFromStore(next, "missing")).toBe(next);
  });
});

describe("parseCopyStore / serializeCopyStore 防御读取", () => {
  const defaults: CopyStoreData = { days: {}, completions: 0, samples: {} };

  it("null / 坏 JSON / 非对象一律回落空记录", () => {
    for (const raw of [null, "not json", "[]", '"string"', "3", "null"]) {
      expect(parseCopyStore(raw), String(raw)).toEqual(defaults);
    }
  });

  it("字段级兜底：坏 days / 负数 / 小数 / 坏 samples 被清洗", () => {
    const parsed = parseCopyStore(
      JSON.stringify({
        days: { "2026-10-02": 3.9, "2026-10-03": "x", bad: 4, "2026-10-04": -2 },
        completions: 2.9,
        samples: {
          "ps-1": {
            pos: 8,
            total: 5,
            counted: "11111111",
            completions: 2,
            finished: true,
          },
          bad: "x",
        },
      }),
    );
    expect(parsed.days).toEqual({ "2026-10-02": 3, "2026-10-04": 0 });
    expect(parsed.completions).toBe(2);
    expect(parsed.samples).toEqual({
      "ps-1": { pos: 5, total: 5, counted: "11111", completions: 2, finished: true },
    });
  });

  it("样本条目字段缺失 / 坏值逐字段兜底，非对象条目丢弃", () => {
    const parsed = parseCopyStore(
      JSON.stringify({
        samples: {
          s1: { pos: -1, total: "x", counted: 42, completions: -2, finished: "yes" },
          s2: [],
        },
      }),
    );
    expect(parsed.samples).toEqual({
      s1: { pos: 0, total: 0, counted: "", completions: 0, finished: false },
    });
  });

  it("序列化形状 = config.md 约定（days / completions / samples）", () => {
    const store: CopyStoreData = {
      days: { "2026-10-05": 3 },
      completions: 1,
      samples: {
        s1: { pos: 2, total: 4, counted: "11", completions: 1, finished: false },
      },
    };
    const serialized = JSON.parse(serializeCopyStore(store)) as Record<string, unknown>;
    expect(Object.keys(serialized)).toEqual(["days", "completions", "samples"]);
    expect(serialized).toEqual(store);
    expect(parseCopyStore(JSON.stringify(store))).toEqual(store);
  });
});

describe("输入事件策略（IME / 粘贴拦截 / 退格）", () => {
  it("粘贴与拖放类型一律拦截", () => {
    for (const type of [
      "insertFromPaste",
      "insertFromDrop",
      "insertFromPasteAsQuotation",
      "insertFromYank",
      "insertReplacementText",
    ]) {
      expect(isBlockedCopyInputType(type), type).toBe(true);
    }
    expect(isBlockedCopyInputType("insertText")).toBe(false);
    expect(isBlockedCopyInputType("insertCompositionText")).toBe(false);
  });

  it("composition 期间不判定；compositionend 才提交一次（Safari input 先于 end 也去重）", () => {
    let policy = copyCompositionStart();
    const during = copyInputEvent(policy, {
      inputType: "insertCompositionText",
      data: "你",
      isComposing: true,
    });
    expect(during.action).toEqual({ kind: "none" });
    expect(during.policy).toBe(policy);
    policy = during.policy;
    const safariInput = copyInputEvent(policy, {
      inputType: "insertText",
      data: "你",
      isComposing: false,
    });
    expect(safariInput.action).toEqual({ kind: "none" });
    const ended = copyCompositionEnd("你");
    expect(ended.action).toEqual({ kind: "type", text: "你" });
    expect(ended.policy.composing).toBe(false);
    expect(ended.policy.suppressCompositionInput).toBe(true);
  });

  it("Chrome：compositionend 后补发 input 被吞掉一次，随后正常输入恢复", () => {
    const ended = copyCompositionEnd("好");
    const extra = copyInputEvent(ended.policy, {
      inputType: "insertText",
      data: "好",
      isComposing: false,
    });
    expect(extra.action).toEqual({ kind: "none" });
    expect(extra.policy.suppressCompositionInput).toBe(false);
    const next = copyInputEvent(extra.policy, {
      inputType: "insertText",
      data: "的",
      isComposing: false,
    });
    expect(next.action).toEqual({ kind: "type", text: "的" });
  });

  it("定时释放抑制标记后也能接受输入；insertCompositionText 在非组合态被忽略", () => {
    const ended = copyCompositionEnd("好");
    const cleared = clearCopyCompositionSuppression(ended.policy);
    expect(copyInputEvent(cleared, { inputType: "insertText", data: "好", isComposing: false }).action).toEqual({
      kind: "type",
      text: "好",
    });
    expect(
      copyInputEvent(INITIAL_COPY_INPUT_POLICY, {
        inputType: "insertCompositionText",
        data: "好",
        isComposing: false,
      }).action,
    ).toEqual({ kind: "none" });
  });

  it("退格只在无组合的无修饰 Backspace 时触发动作；修饰键与其他编辑键一律拦截", () => {
    const key = { key: "Backspace", isComposing: false, ctrlKey: false, metaKey: false, altKey: false };
    expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, key).action).toEqual({ kind: "backspace" });
    for (const modified of [
      { ...key, ctrlKey: true },
      { ...key, metaKey: true },
      { ...key, altKey: true },
      { ...key, shiftKey: true },
    ]) {
      expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, modified).action).toEqual({ kind: "block" });
    }
    expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...key, isComposing: true }).action).toEqual({
      kind: "none",
    });
    const composing = copyCompositionStart();
    expect(copyKeyDownEvent(composing, key).action).toEqual({ kind: "none" });
    expect(
      copyInputEvent(INITIAL_COPY_INPUT_POLICY, {
        inputType: "deleteContentBackward",
        data: null,
        isComposing: false,
      }).action,
    ).toEqual({ kind: "none" });
  });

  it("屏蔽方向键 / Home / End / 翻页 / Delete / 换行 / 空白与修饰快捷键；保留 Tab 与普通字符", () => {
    const base = { isComposing: false, ctrlKey: false, metaKey: false, altKey: false };
    for (const name of [
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "Home",
      "End",
      "PageUp",
      "PageDown",
      "Delete",
      "Insert",
      "Enter",
      " ",
      "　",
    ]) {
      expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...base, key: name }).action, name).toEqual({
        kind: "block",
      });
    }
    for (const combo of [
      { key: "a", ctrlKey: true },
      { key: "A", metaKey: true },
      { key: "z", ctrlKey: true },
      { key: "Z", ctrlKey: true, shiftKey: true },
      { key: "y", ctrlKey: true },
      { key: "x", metaKey: true },
      { key: "v", ctrlKey: true },
    ]) {
      expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...base, ...combo }).action, combo.key).toEqual({
        kind: "block",
      });
    }
    expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...base, key: "Tab" }).action).toEqual({
      kind: "none",
    });
    expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...base, key: "Tab", shiftKey: true }).action).toEqual({
      kind: "none",
    });
    expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...base, key: "甲" }).action).toEqual({
      kind: "none",
    });
  });

  it("IME 按键（组合态 / isComposing / keyCode 229 / Process）不得阻断", () => {
    const imeKey = { key: "Enter", isComposing: false, ctrlKey: false, metaKey: false, altKey: false };
    const composing = copyCompositionStart();
    expect(copyKeyDownEvent(composing, { ...imeKey, key: "ArrowLeft" }).action).toEqual({
      kind: "none",
    });
    expect(copyKeyDownEvent(composing, { ...imeKey, key: "Backspace" }).action).toEqual({
      kind: "none",
    });
    expect(copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...imeKey, isComposing: true }).action).toEqual({
      kind: "none",
    });
    expect(
      copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...imeKey, key: "Process" }).action,
    ).toEqual({ kind: "none" });
    expect(
      copyKeyDownEvent(INITIAL_COPY_INPUT_POLICY, { ...imeKey, keyCode: 229 }).action,
    ).toEqual({ kind: "none" });
    expect(isImeCopyKeyEvent({ ...imeKey, key: "Process" })).toBe(true);
    expect(isImeCopyKeyEvent({ ...imeKey, keyCode: 229 })).toBe(true);
    expect(isImeCopyKeyEvent({ ...imeKey, isComposing: true })).toBe(true);
    expect(isImeCopyKeyEvent({ ...imeKey, key: "a" })).toBe(false);
  });

  it("输入类型拦截扩展：撤销重做 / 剪切 / 前删 / 换行，空白输入不进入", () => {
    for (const type of [
      "historyUndo",
      "historyRedo",
      "deleteByCut",
      "deleteByDrag",
      "deleteContentForward",
      "deleteWordBackward",
      "insertLineBreak",
      "insertParagraph",
      "insertTab",
    ]) {
      expect(isBlockedCopyInputType(type), type).toBe(true);
      expect(
        copyInputEvent(INITIAL_COPY_INPUT_POLICY, {
          inputType: type,
          data: "x",
          isComposing: false,
        }).action,
        type,
      ).toEqual({ kind: "none" });
    }
    for (const text of [" ", "\n", "\u3000", " \t\n"]) {
      expect(
        copyInputEvent(INITIAL_COPY_INPUT_POLICY, {
          inputType: "insertText",
          data: text,
          isComposing: false,
        }).action,
        JSON.stringify(text),
      ).toEqual({ kind: "none" });
      expect(copyCompositionEnd(text).action, JSON.stringify(text)).toEqual({ kind: "none" });
    }
  });
});
