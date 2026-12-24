import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTHOR_CATALOG,
  type PracticeSampleSummary,
} from "@whispering233/ai-editor-shared";
import { buttonHtml, minutesAgo, renderHtml, textareas } from "../test-fixtures";
import {
  buildCopyTranscript,
  copyBlockRuns,
  createCopySessionState,
  emptyCopyStore,
  type CopySessionState,
  type CopyStoreData,
} from "../lib/copying";
import { DEFAULT_WRITING_PREFS, type WritingPrefs } from "../hooks/use-writing-prefs";
import { CopyListBody, CopySampleRow, CopyWorkGroup, default as CopyList } from "./CopyList";
import CopySession, { copyResetConfirmOptions } from "./CopySession";
import { CopyEntryLink } from "./PracticeDetail";
import { CopyTranscript } from "../components/copying/copy-transcript";
import { CopyTypingArea } from "../components/copying/copy-typing-area";
import {
  CopyMetricsRow,
  CopyProgressBar,
  CopyProgressPanel,
  CopyStatsBar,
} from "../components/copying/copy-progress";
import { CopyResultCard } from "../components/copying/copy-result-card";
import { practiceSampleGroups } from "../lib/practice";

const JIANGNAN = AUTHOR_CATALOG.jiangnan;
const WORK = JIANGNAN.works[0];

function sample(overrides: Partial<PracticeSampleSummary> = {}): PracticeSampleSummary {
  return {
    id: "ps-1",
    workId: WORK.id,
    excerptLabel: "开头一段",
    charCount: 120,
    hasDraft: false,
    hasFeedback: false,
    createdAt: minutesAgo(10),
    updatedAt: minutesAgo(5),
    ...overrides,
  };
}

function storeWith(overrides: Partial<CopyStoreData> = {}): CopyStoreData {
  return {
    days: { "2026-10-05": 3, "2026-10-04": 4 },
    completions: 2,
    samples: {},
    ...overrides,
  };
}

const PREFS: WritingPrefs = {
  ...DEFAULT_WRITING_PREFS,
  font: "song",
  fontSize: 20,
  lineHeight: 1.8,
  paper: "cream",
};

function transcriptState(): CopySessionState {
  const data = buildCopyTranscript("甲 乙丙\n丁");
  const base = createCopySessionState(
    { pos: 0, total: 0, counted: "", completions: 0, finished: false },
    data.chars,
  );
  return { ...base, pos: 2, counted: "1", wrong: { 1: "错" } };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("抄写练习列表页（#/copy）", () => {
  it("页头常驻模板 + 标题「抄写练习」，首帧骨架不显示空态", () => {
    const html = renderHtml(<CopyList />);
    expect(html).toContain("flex h-full min-h-0 flex-col");
    expect(html).toContain("flex min-h-0 flex-1 flex-col overflow-y-auto");
    expect(html).toContain("抄写练习");
    expect(html).toContain("ant-skeleton");
    expect(html).toContain("今日抄写字数");
    expect(html).toContain("累计抄写字数");
    expect(html).toContain("累计完成次数");
    expect(html).not.toContain("还没有范文样本");
  });

  it("顶部统计条三格 card：今日 / 累计 / 完成次数取自本机记录", () => {
    const html = renderHtml(
      <CopyStatsBar store={storeWith()} todayKey="2026-10-05" />,
    );
    expect(html).toContain("今日抄写字数");
    expect(html).toContain("累计抄写字数");
    expect(html).toContain("累计完成次数");
    expect(html).toContain("text-xl tabular-nums");
    expect(html).toMatch(/>3<\/div>/);
    expect(html).toMatch(/>7<\/div>/);
    expect(html).toMatch(/>2<\/div>/);
  });

  it("空态：还没有范文样本 + 去 #/practice 的链接（本页不新建样本）", () => {
    const html = renderHtml(
      <CopyListBody groups={[]} store={emptyCopyStore()} todayKey="2026-10-05" />,
    );
    expect(html).toContain("还没有范文样本");
    expect(html).toContain('href="#/practice"');
    expect(html).not.toContain("<button");
  });

  it("加载态（groups = null）：统计条仍在、列表显示骨架", () => {
    const html = renderHtml(
      <CopyListBody groups={null} store={emptyCopyStore()} todayKey="2026-10-05" />,
    );
    expect(html).toContain("今日抄写字数");
    expect(html).toContain("ant-skeleton");
    expect(html).not.toContain("还没有范文样本");
  });

  it("按作品分组复用 practiceSampleGroups：组名 + 篇数 + 样本行", () => {
    const groups = practiceSampleGroups(JIANGNAN, [
      sample(),
      sample({ id: "ps-2", excerptLabel: "结尾一段", updatedAt: minutesAgo(1) }),
    ]);
    const html = renderHtml(
      <CopyWorkGroup group={groups[0]} store={storeWith()} />,
    );
    expect(html).toContain(WORK.name);
    expect(html).toContain("2 篇范文");
    const first = html.indexOf("开头一段");
    const second = html.indexOf("结尾一段");
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(-1);
    expect(second).toBeLessThan(first);
  });

  it("样本行无记录：未开始 + 不渲染进度条 + 显示 —，整行进 #/copy/:id", () => {
    const html = renderHtml(
      <CopySampleRow sample={sample({ id: "ps-7" })} workName={WORK.name} record={undefined} />,
    );
    expect(html).toContain('href="#/copy/ps-7"');
    expect(html).toContain("开头一段");
    expect(html).toContain("未开始");
    expect(html).toContain("—");
    expect(html).not.toContain("已抄 ");
    expect(html).not.toContain("抄完 ");
    expect(html).toContain("5 分钟前");
  });

  it("样本行有记录：抄写中 + 进度条 + 已抄 X / Y 字 + 抄完 N 次", () => {
    const html = renderHtml(
      <CopySampleRow
        sample={sample()}
        workName={WORK.name}
        record={{ pos: 2, total: 5, counted: "11", completions: 1, finished: false }}
      />,
    );
    expect(html).toContain("抄写中");
    expect(html).toContain("已抄 2 / 5 字");
    expect(html).toContain("width:40%");
    expect(html).toContain("bg-muted");
    expect(html).toContain("bg-primary");
    expect(html).toContain("抄完 1 次");
    expect(html).toContain("tabular-nums");
  });

  it("样本行走完显示已完成；片段说明留空回作品名", () => {
    const html = renderHtml(
      <CopySampleRow
        sample={sample({ excerptLabel: "   " })}
        workName={WORK.name}
        record={{ pos: 5, total: 5, counted: "11111", completions: 2, finished: true }}
      />,
    );
    expect(html).toContain(WORK.name);
    expect(html).toContain("已完成");
    expect(html).toContain("抄完 2 次");
  });
});

describe("抄写页（#/copy/:sampleId）", () => {
  it("首帧页头「抄写练习」+ 骨架（详情未到不白屏）", () => {
    const html = renderHtml(<CopySession sampleId="ps-1" />);
    expect(html).toContain("flex h-full min-h-0 flex-col");
    expect(html).toContain("抄写练习");
    expect(html).toContain("ant-skeleton");
    expect(html).not.toContain("<textarea");
  });

  it("进度区：全宽进度条 + 已抄 X / Y 字 · N%", () => {
    const html = renderHtml(<CopyProgressPanel pos={1} total={3} />);
    expect(html).toContain("已抄 1 / 3 字 · 33%");
    expect(html).toContain("width:33%");
    expect(html).toContain("w-full");
  });

  it("进度条宽度夹逼 0–100%", () => {
    expect(renderHtml(<CopyProgressBar percent={-5} />)).toContain("width:0%");
    expect(renderHtml(<CopyProgressBar percent={150} />)).toContain("width:100%");
    expect(renderHtml(<CopyProgressBar percent={Number.NaN} />)).toContain("width:0%");
  });

  it("实时指标行：用时 / 速度 / 正确率 / 错误次数 / 今日字数 / 累计字数", () => {
    const html = renderHtml(
      <CopyMetricsRow
        elapsedMs={65_000}
        speed={40}
        accuracy={80}
        errorCount={2}
        todayChars={12}
        totalChars={34}
      />,
    );
    expect(html).toContain("本次用时 00:01:05");
    expect(html).toContain("速度 40 字/分");
    expect(html).toContain("正确率 80%");
    expect(html).toContain("错误次数 2");
    expect(html).toContain("今日字数 12");
    expect(html).toContain("累计字数 34");
    expect(html).toContain("tabular-nums");
  });

  it("左栏范文：抄对实色、错字保留范文原字并标红、当前字同未抄淡色 + 主色下划线、未抄淡色", () => {
    const transcript = buildCopyTranscript("甲 乙丙\n丁");
    const html = renderHtml(
      <CopyTranscript transcript={transcript} state={transcriptState()} writingPrefs={PREFS} />,
    );
    expect(html).toMatch(/class="text-foreground"[^>]*>甲<\/span>/);
    expect(html).toMatch(/class="text-error-text"[^>]*>乙<\/span>/);
    expect(html).not.toContain(">错</span>");
    const currentClass = html.match(/class="([^"]*)"[^>]*>丙<\/span>/)?.[1] ?? "";
    expect(currentClass).toContain("text-muted-foreground/40");
    expect(currentClass).toContain("underline");
    expect(currentClass).toContain("decoration-primary");
    expect(currentClass).toContain("decoration-2");
    expect(currentClass).toContain("underline-offset-4");
    expect(currentClass).not.toContain("text-primary");
    expect(currentClass).not.toContain("bg-accent");
    expect(currentClass).not.toContain("opacity-40");
    expect(html).toContain("opacity-40");
    expect(html).toContain(">丁</span>");
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="抄写范文"');
    expect(html).toContain("caption-text");
    expect(html).toContain(">范文</div>");
    expect(html).toContain("select-none");
    expect(html).toContain("overflow-y-auto");
    expect(textareas(html)).toHaveLength(0);
    expect(html).not.toContain("onInput");
  });

  it("左栏范文保留空白与换行原排版（按块渲染，空行占行）", () => {
    const transcript = buildCopyTranscript("甲 乙\n\n丙");
    expect(transcript.blocks).toHaveLength(3);
    const html = renderHtml(
      <CopyTranscript
        transcript={transcript}
        state={createCopySessionState(
          { pos: 0, total: 0, counted: "", completions: 0, finished: false },
          transcript.chars,
        )}
        writingPrefs={PREFS}
      />,
    );
    expect(html).toContain("\u00a0");
    const runs = copyBlockRuns(transcript.blocks[0], transcript.chars, { pos: 0, wrong: {} });
    expect(runs.map((run) => run.status)).toEqual(["current", "plain", "pending"]);
  });

  it("左栏范文纸面：写作偏好变量与纸色底（不叠 card 底色）、无输入控件", () => {
    const transcript = buildCopyTranscript("甲乙");
    const html = renderHtml(
      <CopyTranscript
        transcript={transcript}
        state={createCopySessionState(
          { pos: 0, total: 0, counted: "", completions: 0, finished: false },
          transcript.chars,
        )}
        writingPrefs={PREFS}
      />,
    );
    expect(html).toContain("--writing-font-size:20px");
    expect(html).toContain("--writing-line-height:1.8");
    expect(html).toContain("--writing-font:");
    expect(html).toContain("--paper-bg:var(--paper-cream)");
    expect(html).toContain("background-color:var(--paper-bg, var(--background))");
    expect(html).toContain("rounded-lg border border-border");
    expect(html).not.toContain("ant-card");
    expect(textareas(html)).toHaveLength(0);
  });

  it("右栏打字区：同一纸面面板 + 可见 Input.TextArea，显示文本由状态派生", () => {
    const transcript = buildCopyTranscript("甲 乙丙\n丁");
    const html = renderHtml(
      <CopyTypingArea
        transcript={transcript}
        state={transcriptState()}
        writingPrefs={PREFS}
        onType={() => null}
        onBackspace={() => null}
      />,
    );
    expect(html).toContain("--writing-font-size:20px");
    expect(html).toContain("--writing-line-height:1.8");
    expect(html).toContain("--writing-font:");
    expect(html).toContain("--paper-bg:var(--paper-cream)");
    expect(html).toContain("background-color:var(--paper-bg, var(--background))");
    expect(html).toContain("rounded-lg border border-border");
    expect(html).toContain("caption-text");
    expect(html).toContain(">打字区</div>");
    expect(html).not.toContain("ant-card");
    const areas = textareas(html);
    expect(areas).toHaveLength(1);
    expect(areas[0]).toContain('aria-label="抄写输入"');
    expect(areas[0]).toContain("ant-input");
    expect(areas[0]).toContain("background-color:transparent");
    expect(areas[0]).toContain("resize:none");
    expect(areas[0]).toContain("height:100%");
    expect(areas[0]).toContain("甲错");
    expect(areas[0]).not.toContain("乙");
    expect(areas[0]).not.toContain("value=");
    expect(areas[0]).not.toContain("autoSize");
    expect(areas[0]).not.toContain("opacity-0");
    expect(areas[0]).not.toContain("h-px");
  });

  it("右栏打字区：显示文本按范文段落边界自动换行，含空行与当前字提前换行", () => {
    const transcript = buildCopyTranscript("甲 乙\n丙 丁\n\n戊");
    const base = createCopySessionState(
      { pos: 0, total: 0, counted: "", completions: 0, finished: false },
      transcript.chars,
    );
    function typingArea(pos: number): string {
      const html = renderHtml(
        <CopyTypingArea
          transcript={transcript}
          state={{ ...base, pos, wrong: {} }}
          writingPrefs={PREFS}
          onType={() => null}
          onBackspace={() => null}
        />,
      );
      return textareas(html)[0];
    }
    expect(typingArea(2)).toContain("甲乙\n");
    expect(typingArea(2)).not.toContain("甲乙丙");
    expect(typingArea(3)).toContain("甲乙\n丙");
    expect(typingArea(4)).toContain("甲乙\n丙丁\n\n");
    expect(typingArea(5)).toContain("甲乙\n丙丁\n\n戊");
    expect(typingArea(5)).not.toContain("戊\n");
  });

  it("完成态结果卡：八项指标 + primary「重新抄写」", () => {
    const html = renderHtml(
      <CopyResultCard
        metrics={{
          elapsedMs: 65_000,
          speed: 40,
          accuracy: 80,
          errorCount: 2,
          todayChars: 12,
          totalChars: 34,
          totalCompletions: 3,
          sampleCompletions: 2,
        }}
        onReset={() => {}}
      />,
    );
    expect(html).toContain("本次抄写");
    for (const label of [
      "本次用时",
      "速度",
      "正确率",
      "错误数",
      "今日字数",
      "累计字数",
      "累计完成次数",
      "样本完成次数",
    ]) {
      expect(html, label).toContain(label);
    }
    expect(html).toContain("00:01:05");
    expect(html).toContain("40 字/分");
    expect(html).toContain("80%");
    const reset = buttonHtml(html, "重新抄写");
    expect(reset).toContain("ant-btn-primary");
  });

  it("重置确认文案区分未完成 / 已完成，并说明保留完成次数与按天字数", () => {
    const fresh = copyResetConfirmOptions(false);
    expect(fresh.title).toBe("从头开始？");
    expect(fresh.danger).toBe(true);
    expect(fresh.description).toContain("已完成次数与按天字数保持不变");
    expect(copyResetConfirmOptions(true).title).toBe("重新抄写？");
  });
});

describe("范文样本详情页的「抄写」入口", () => {
  const ELEMENT_PROPS = { sampleId: "ps-7", confirmDiscard: () => Promise.resolve(true) };

  function onClickOf(confirmDiscard: () => Promise<boolean>) {
    const element = CopyEntryLink({ sampleId: "ps-7", confirmDiscard });
    return (element.props as { onClick: (event: unknown) => void }).onClick;
  }

  it("链接语义指向 #/copy/:sampleId，文案「抄写」", () => {
    const html = renderHtml(<CopyEntryLink {...ELEMENT_PROPS} />);
    expect(html).toContain('href="#/copy/ps-7"');
    expect(html).toMatch(/抄\s*写/);
  });

  it("普通左键先过未保存草稿确认（同一动作只问一次），确认后才 navigate", async () => {
    vi.stubGlobal("window", { location: { hash: "" } });
    const calls: number[] = [];
    const onClick = onClickOf(() => {
      calls.push(1);
      return Promise.resolve(true);
    });
    const preventDefault = vi.fn();
    onClick({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(preventDefault).toHaveBeenCalled();
    expect(calls).toEqual([1]);
    expect((window as unknown as { location: { hash: string } }).location.hash).toBe("#/copy/ps-7");
  });

  it("取消确认则不跳转", async () => {
    vi.stubGlobal("window", { location: { hash: "" } });
    const onClick = onClickOf(() => Promise.resolve(false));
    onClick({
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      preventDefault: vi.fn(),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((window as unknown as { location: { hash: string } }).location.hash).toBe("");
  });

  it("修饰键 / 中键保留浏览器新标签页（不阻止默认、不弹确认）", () => {
    vi.stubGlobal("window", { location: { hash: "" } });
    const calls: number[] = [];
    const onClick = onClickOf(() => {
      calls.push(1);
      return Promise.resolve(true);
    });
    for (const event of [
      { button: 0, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false },
      { button: 0, metaKey: false, ctrlKey: true, shiftKey: false, altKey: false },
      { button: 1, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false },
    ]) {
      const preventDefault = vi.fn();
      onClick({ ...event, preventDefault });
      expect(preventDefault).not.toHaveBeenCalled();
    }
    expect(calls).toEqual([]);
  });
});
