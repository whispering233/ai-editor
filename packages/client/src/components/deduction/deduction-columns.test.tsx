// 三列对照 + 路径面包屑的渲染契约（DESIGN.md `deduction-page`「三列对照」/「路径面包屑」）。
// 仓内无 jsdom（同 `pages/hook-panel.test.tsx` 惯例，一律 SSR 静态断言）：末轮 / 历史轮的按钮差、
// 列头文案与 `N 章`、章条目的编号 / 枚举 chip、已选中列的描边与主色，以及面包屑的级数与点击回调
// （回调靠元素树派发——组件无 hooks，直接调用函数拿到元素描述后取 `RefChip` 的 onClick 跑一遍）。
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type {
  DeductionCandidate,
  DeductionChapter,
  DeductionRound,
} from "@whispering233/ai-editor-shared";
import { DEDUCTION_COLUMN_MIN_WIDTH } from "@whispering233/ai-editor-shared";
import { DeductionBreadcrumb } from "./deduction-breadcrumb";
import { DeductionColumns } from "./deduction-columns";
import { RefChip } from "../ui/ref-chip";
import { buildDeductionPath } from "@/lib/deduction-path";

/** 沿元素树收集 `RefChip`（面包屑每级 = 一枚可点 chip；跳过分隔符与 Fragment 包装） */
function collectRefChips(node: ReactNode): ReactElement<{ onClick?: () => void }>[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (Array.isArray(node)) return node.flatMap((child) => collectRefChips(child));
  if (typeof node !== "object") return [];
  const element = node as ReactElement<{ children?: ReactNode; onClick?: () => void }>;
  if (element.type === RefChip) return [element];
  return collectRefChips(element.props?.children);
}

/** 一条章骨架 */
function chapter(ord: number, title: string, extra: Partial<DeductionChapter> = {}): DeductionChapter {
  return { ord, title, summary: `${title}的计划摘要`, ...extra };
}

/** 一条候选 */
function candidate(
  id: string,
  ord: number,
  label: string,
  chapters: DeductionChapter[],
): DeductionCandidate {
  return { id, ord, label, chapters };
}

/** 一轮：三条候选（两条 2 章 + 一条 1 章），选中第一条 */
const ROUND: DeductionRound = {
  id: "dr-2",
  parentCandidateId: "dc-1a",
  selectedCandidateId: "dc-2a",
  params: { chapter_count: 2, labels: [null, null, null] },
  createdAt: "2026-11-01T00:00:00Z",
  candidates: [
    candidate("dc-2a", 0, "正面冲突", [
      chapter(0, "雪夜出走", { function: "turn", tension: "high" }),
      chapter(1, "旧盟友"),
    ]),
    candidate("dc-2b", 1, "暂避锋芒", [chapter(0, "退守"), chapter(1, "谈和")]),
    candidate("dc-2c", 2, "第三条路", [chapter(0, "谈判")]),
  ],
};

/** 某段文本在 html 里出现的次数 */
function count(html: string, text: string): number {
  return html.split(text).length - 1;
}

/** SSR 在相邻文本节点之间插 `<!-- -->`（`{n} 章` = 数字 + 「 章」两段）——断言前归一掉 */
function render(node: ReactElement): string {
  return renderToStaticMarkup(node).replaceAll("<!-- -->", "");
}

describe("DeductionColumns · 末轮 / 历史轮的按钮差", () => {
  it("末轮（给了 onSelect）：三条候选列底各一枚「选这条」", () => {
    const html = render(<DeductionColumns round={ROUND} onSelect={() => {}} />);
    expect(count(html, "选这条")).toBe(ROUND.candidates.length);
  });

  it("历史轮（不传 onSelect）：三列只读，列底不渲染按钮", () => {
    const html = render(<DeductionColumns round={ROUND} />);
    expect(html).not.toContain("选这条");
    expect(html).not.toContain("<button");
  });

  it("选中提交在途：列底按钮禁用（防连点）", () => {
    const html = render(
      <DeductionColumns round={ROUND} selecting onSelect={() => {}} />,
    );
    expect(count(html, "disabled")).toBeGreaterThanOrEqual(ROUND.candidates.length);
  });
});

describe("DeductionColumns · 列头与列体", () => {
  it("列头 = 走向标签 + 右端 `N 章`；标签进 `title`（截断时仍可读全文）", () => {
    const html = render(<DeductionColumns round={ROUND} />);
    for (const item of ROUND.candidates) {
      expect(html).toContain(item.label);
      expect(html).toContain(`title="${item.label}"`);
    }
    expect(html).toContain("2 章");
    expect(html).toContain("1 章");
  });

  it("章条目 = `第k章`（候选内序号 1-based）+ 标题 + 摘要 + 非空枚举 chip", () => {
    const html = render(<DeductionColumns round={ROUND} />);
    expect(html).toContain("第1章");
    expect(html).toContain("第2章");
    expect(html).toContain("雪夜出走");
    expect(html).toContain("雪夜出走的计划摘要");
    // 叙事功能 / 张力度 → 中文标签（shared 常量单源）
    expect(html).toContain("转折");
    expect(html).toContain("张力·高");
    // 未填枚举的章：不渲染空 chip（`旧盟友` 那一条只有编号 + 标题 + 摘要）
    expect(html).not.toContain("张力·低");
  });

  it("已选中列 = primary 描边 + 列头随主色；未选中列仍是 hairline", () => {
    const html = render(<DeductionColumns round={ROUND} />);
    expect(html).toContain("border-primary");
    expect(html).toContain("text-primary");
    expect(html).toContain("border-border");
  });

  it("列宽下限来自 shared 常量（页面不写死像素）", () => {
    const html = render(<DeductionColumns round={ROUND} />);
    expect(html).toContain(`minmax(${DEDUCTION_COLUMN_MIN_WIDTH}px, 1fr)`);
    expect(html).toContain("align-items:start");
  });
});

describe("DeductionBreadcrumb · 级数与当前轮", () => {
  /** 三轮路径：dr-1（选中 走向 A）→ dr-2（选中 续走向 A）→ dr-3（未选） */
  const PATH = buildDeductionPath([
    {
      id: "dr-1",
      parentCandidateId: null,
      selectedCandidateId: "dc-1a",
      params: { chapter_count: 1, labels: [null, null, null] },
      createdAt: "2026-11-01T00:00:00Z",
      candidates: [candidate("dc-1a", 0, "走向 A", [chapter(0, "一")])],
    },
    {
      id: "dr-2",
      parentCandidateId: "dc-1a",
      selectedCandidateId: "dc-2a",
      params: { chapter_count: 1, labels: [null, null, null] },
      createdAt: "2026-11-01T01:00:00Z",
      candidates: [candidate("dc-2a", 0, "续走向 A", [chapter(0, "二")])],
    },
    {
      id: "dr-3",
      parentCandidateId: "dc-2a",
      selectedCandidateId: null,
      params: { chapter_count: 1, labels: [null, null, null] },
      createdAt: "2026-11-01T02:00:00Z",
      candidates: [candidate("dc-3a", 0, "更深 A", [chapter(0, "三")])],
    },
  ]);

  it("每级一枚可点 chip（级数 = 路径级数），未选的轮显示「未选」", () => {
    const html = render(
      <DeductionBreadcrumb path={PATH} currentRoundId="dr-3" onSelectRound={() => {}} />,
    );
    expect(count(html, "<button")).toBe(PATH.levels.length);
    expect(count(html, "›")).toBe(PATH.levels.length - 1);
    expect(html).toContain("走向 A");
    expect(html).toContain("续走向 A");
    expect(html).toContain("未选");
  });

  it("当前展示的那一级用主色标出（回看历史轮时是历史级）", () => {
    const html = render(
      <DeductionBreadcrumb path={PATH} currentRoundId="dr-1" onSelectRound={() => {}} />,
    );
    expect(html).toContain("text-primary");
    // 每级的 `title` 带轮次序号（回看中 / 末轮都靠它定位）
    expect(html).toContain("第 1 轮");
    expect(html).toContain("第 3 轮");
  });

  it("只有一轮时不渲染这一行（没有可回看的上级）", () => {
    const single = buildDeductionPath([
      {
        id: "dr-1",
        parentCandidateId: null,
        selectedCandidateId: null,
        params: { chapter_count: 1, labels: [null, null, null] },
        createdAt: "2026-11-01T00:00:00Z",
        candidates: [candidate("dc-1a", 0, "走向 A", [chapter(0, "一")])],
      },
    ]);
    expect(
      render(
        <DeductionBreadcrumb path={single} currentRoundId="dr-1" onSelectRound={() => {}} />,
      ),
    ).toBe("");
  });

  it("点击任一级 → 回调该级的轮次 id（回看那一轮）", () => {
    const clicks: string[] = [];
    // 组件无 hooks：直接调用得到元素描述，再取 `RefChip` 的 onClick 跑一遍（= 点击派发）
    const element = DeductionBreadcrumb({
      path: PATH,
      currentRoundId: "dr-3",
      onSelectRound: (roundId) => clicks.push(roundId),
    });
    const levels = collectRefChips(element);
    expect(levels).toHaveLength(PATH.levels.length);
    for (const chip of levels) chip.props.onClick?.();
    expect(clicks).toEqual(PATH.levels.map((level) => level.round.id));
  });
});