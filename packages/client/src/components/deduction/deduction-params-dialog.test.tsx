// 参数面板内容体的 SSR 走查（仓内无 jsdom：用 react-dom/server 直渲染内容体，
// 弹窗外壳走 portal，SSR 渲染不出来——同 `export-book-dialog` / `create-character-dialog` 先例）。
// 契约依据 = DESIGN.md `deduction-page`「参数面板」：三段分组、章数档位派生自 shared 常量、
// 三格标签可留空 / 可预填、必含要素 = 实体多选、在途不可关。
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DEDUCTION_CHAPTER_COUNT_MAX,
  DEDUCTION_CHAPTER_COUNT_MIN,
} from "@whispering233/ai-editor-shared";
import {
  DeductionParamsFormBody,
  canCloseParamsDialog,
  type DeductionParamsFormBodyProps,
} from "./deduction-params-dialog";
import { deductionChapterCountOptions, type DeductionParamsForm } from "@/lib/deduction-params";

/** 空表单（章数取下界，三格留空） */
const EMPTY_FORM: DeductionParamsForm = {
  premise: "",
  chapterCount: DEDUCTION_CHAPTER_COUNT_MIN,
  goal: "",
  mustInclude: [],
  forbidden: "",
  labels: ["", "", ""],
};

/** 候选实体（一类一条） */
const CANDIDATES: DeductionParamsFormBodyProps["candidates"] = {
  status: "ready",
  groups: [{ label: "人物", options: [{ value: "character:char-1", label: "沈砚" }] }],
  refs: [{ type: "character", id: "char-1" }],
};

/** SSR 在相邻文本节点之间插 `<!-- -->`——断言前归一掉 */
function render(overrides: Partial<DeductionParamsFormBodyProps> = {}): string {
  return renderToString(
    <DeductionParamsFormBody
      form={EMPTY_FORM}
      onChange={() => {}}
      candidates={CANDIDATES}
      onRetryCandidates={() => {}}
      submitting={false}
      submitError={null}
      onSubmit={() => {}}
      onCancel={() => {}}
      {...overrides}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

/** 含某段文字的 `<button>` 起始标签（antd 两字按钮会插空格：`保 存`） */
function buttonTagFor(html: string, text: RegExp): string {
  const index = html.search(text);
  expect(index).toBeGreaterThan(-1);
  return html.slice(0, index).split("<button").pop() ?? "";
}

describe("故事前提（仅空卷根轮）", () => {
  it("premiseApplicable = true 才渲染字段；false 不渲染", () => {
    const shown = render({ premiseApplicable: true });
    expect(shown).toContain("故事前提");
    expect(shown).toContain("先写一句前提，AI 才能按它开篇");
    expect(render()).not.toContain("故事前提");
  });
});

describe("三段结构与字段标签", () => {
  it("七个字段全在（章数 / 目标 / 必含要素 / 禁忌 / 冲突强度 / 结构功能 / 三格标签）", () => {
    const html = render();
    for (const label of [
      "本轮章数",
      "本轮目标",
      "必含要素",
      "禁忌",
      "冲突强度",
      "结构功能",
      "走向标签（三条候选各一格）",
    ]) {
      expect(html).toContain(label);
    }
  });

  it("章数档位 = 常量区间内的每一档（标签带单位，档位本身来自 lib 派生）", () => {
    const html = render();
    for (const count of deductionChapterCountOptions()) {
      expect(html).toContain(`${count} 章`);
    }
    // 区间外不出现（上界 + 1 的那一档）
    expect(html).not.toContain(`${DEDUCTION_CHAPTER_COUNT_MAX + 1} 章`);
    expect(html).toContain(`${DEDUCTION_CHAPTER_COUNT_MIN} 章`);
  });
});

describe("三格走向标签：留空 / 预填", () => {
  it("全留空：三个输入框都是空值，占位符说明「留空 = 自定」", () => {
    const html = render();
    expect(html.split('placeholder="第1格（留空 = 自定）"').length - 1).toBe(1);
    expect(html.split('placeholder="第3格（留空 = 自定）"').length - 1).toBe(1);
    expect(html).not.toContain('value="正面冲突"');
  });

  it("预填：已填的格子把原标签挂在 value 上（混合标签只改一格的基础）", () => {
    const html = render({ form: { ...EMPTY_FORM, labels: ["正面冲突", "", "孤注一掷"] } });
    expect(html).toContain('value="正面冲突"');
    expect(html).toContain('value="孤注一掷"');
    // 中间那格仍是空值（占位符只有一个第2格）
    expect(html.split('placeholder="第2格（留空 = 自定）"').length - 1).toBe(1);
  });
});

describe("必含要素：实体多选 + 候选加载失败不阻断其余字段", () => {
  it("已选实体显示为 chip（值 = type:id，标签 = 实体名）", () => {
    const html = render({
      form: { ...EMPTY_FORM, mustInclude: [{ type: "character", id: "char-1" }] },
    });
    expect(html).toContain("沈砚");
  });

  it("候选加载失败：给错误条 + 重试，必含要素不可选（其余参数照常可填）", () => {
    const html = render({ candidates: { status: "failed", groups: [], refs: [] } });
    expect(html).toContain("实体列表加载失败，必含要素暂不可选");
    // antd 会给两个汉字的按钮文案插空格（autoInsertSpace）——按可含空格断言
    expect(html).toMatch(/重\s试/);
    // 其他字段（目标输入框）仍在
    expect(html).toContain('placeholder="留空 = 由 AI 自定"');
  });
});

describe("在途与错误面", () => {
  it("在途不可关（判定单源 = canCloseConfirm）：submitting 时两个按钮都禁用", () => {
    expect(canCloseParamsDialog(true, false)).toBe(false);
    expect(canCloseParamsDialog(false, false)).toBe(true);
    // 打开方向一律不关
    expect(canCloseParamsDialog(false, true)).toBe(false);

    const html = render({ submitting: true });
    // 保存走 antd 的 `loading`：它**不输出 `disabled` 属性**，而是由 Button 内部
    // 在 handleClick 里 `if (innerLoading || mergedDisabled) return` 阻断
    // （antd/es/button/Button.js）。别为了"让断言好写"再补一个 disabled——那会变成两套在途信号。
    expect(buttonTagFor(html, /保\s*存/)).toContain("ant-btn-loading");
    expect(buttonTagFor(html, /取\s*消/)).toContain("disabled");
  });

  it("未在途：保存是 primary，两个按钮都可点", () => {
    const html = render();
    expect(buttonTagFor(html, /保\s*存/)).not.toContain("disabled");
    expect(buttonTagFor(html, /取\s*消/)).not.toContain("disabled");
  });

  it("提交失败：错误落在页脚上方，已填内容不清空", () => {
    const html = render({ submitError: "参数不合法", form: { ...EMPTY_FORM, goal: "让他付出代价" } });
    expect(html).toContain("参数不合法");
    expect(html).toContain('value="让他付出代价"');
  });
});