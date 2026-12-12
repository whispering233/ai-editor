import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AUTHOR_CATALOG, PRACTICE_OTHER_WORK_LABEL } from "@whispering233/ai-editor-shared";
import type { PracticeSampleSummary } from "@whispering233/ai-editor-shared";
import Practice, { PracticeList, PracticeSampleRow, PracticeWorkGroup } from "./Practice";
import { practiceSampleGroups, type PracticeSampleGroup } from "../lib/practice";

const JIANGNAN = AUTHOR_CATALOG.jiangnan;

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function renderHtml(node: ReactElement): string {
  return renderToString(node).replace(/<!--[^>]*-->/g, "");
}

function makeSample(overrides: Partial<PracticeSampleSummary> = {}): PracticeSampleSummary {
  return {
    id: "ps-1",
    workId: JIANGNAN.works[0].id,
    excerptLabel: "开头一段",
    charCount: 120,
    hasDraft: false,
    hasFeedback: false,
    createdAt: minutesAgo(10),
    updatedAt: minutesAgo(5),
    ...overrides,
  };
}

function oneGroup(samples = [makeSample()]): PracticeSampleGroup[] {
  return practiceSampleGroups(JIANGNAN, samples);
}

const noop = (): void => {};

function elements(node: ReactNode): ReactElement[] {
  if (!isValidElement(node)) return [];
  const out: ReactElement[] = [node];
  Children.forEach((node.props as { children?: ReactNode }).children, (child) => {
    out.push(...elements(child));
  });
  return out;
}

function elementWithText(node: ReactNode, label: string): ReactElement {
  const found = elements(node).find(
    (el) => (el.props as { children?: ReactNode }).children === label,
  );
  expect(found, label).toBeDefined();
  return found as ReactElement;
}

describe("练习列表页容器（#/practice）", () => {
  it("页头常驻模板：section 全高 + 内容进内层可滚容器", () => {
    const html = renderHtml(<Practice />);
    expect(html).toContain("flex h-full min-h-0 flex-col");
    expect(html).toContain("flex min-h-0 flex-1 flex-col overflow-y-auto");
  });

  it("页头 = 文风练习 + 右端组「新建样本」（页面级入口；组内入口在分组行）", () => {
    const html = renderHtml(<Practice />);
    expect(html).toContain("文风练习");
    expect(html).toContain("新建样本");
    expect(html).not.toContain("新建目标");
  });

  it("首帧 = 骨架而非空态（空态只在真拿到空列表后出现，避免加载中误报「还没有」）", () => {
    const html = renderHtml(<Practice />);
    expect(html).not.toContain("还没有范文");
  });
});

describe("列表主体（加载 / 空态 / 作品分组）", () => {
  it("空态：一行引导文案（指向页头「新建样本」；不出现旧入口）", () => {
    const html = renderHtml(<PracticeList groups={[]} onCreateSample={noop} disabled={false} />);
    expect(html).toContain("还没有范文——点「新建样本」导入或粘贴一段");
    expect(html).toContain("border-dashed");
    expect(html).not.toContain("新建目标");
  });

  it("作品分组：section-title 作品名 + caption-text「N 篇范文」+ 组内「新建样本」入口", () => {
    const html = renderHtml(
      <PracticeList
        groups={oneGroup([makeSample(), makeSample({ id: "ps-2" })])}
        onCreateSample={noop}
        disabled={false}
      />,
    );
    expect(html).toContain(JIANGNAN.works[0].name);
    expect(html).toContain("2 篇范文");
    expect(html).toContain("新建样本");
    expect(html).not.toContain(`>${PRACTICE_OTHER_WORK_LABEL}<`);
  });

  it("「其他」组：`workId = null` 与未知 workId 都归它，组标题 = 兜底文案", () => {
    const html = renderHtml(
      <PracticeList
        groups={oneGroup([makeSample({ workId: null }), makeSample({ id: "ps-2", workId: "gone" })])}
        onCreateSample={noop}
        disabled={false}
      />,
    );
    expect(html).toContain(PRACTICE_OTHER_WORK_LABEL);
    expect(html).toContain("2 篇范文");
  });

  it("加载态：groups = null → 骨架（不渲染空态文案）", () => {
    const html = renderHtml(<PracticeList groups={null} onCreateSample={noop} disabled={false} />);
    expect(html).not.toContain("还没有范文");
  });
});

describe("组内「新建样本」（作家未解析禁点 + 把该组作品传出去）", () => {
  it("组内按钮把**该组**的 workId 交给容器（点它取证，不靠源码文案）", () => {
    const group = oneGroup()[0];
    const calls: (string | null)[] = [];
    const tree = PracticeWorkGroup({
      group,
      onCreateSample: (workId) => calls.push(workId),
      disabled: false,
    });
    (elementWithText(tree, "新建样本").props as { onClick: () => void }).onClick();
    expect(calls).toEqual([group.workId]);

    const other = practiceSampleGroups(JIANGNAN, [makeSample({ workId: null })])[0];
    const otherCalls: (string | null)[] = [];
    (elementWithText(
      PracticeWorkGroup({ group: other, onCreateSample: (w) => otherCalls.push(w), disabled: false }),
      "新建样本",
    ).props as { onClick: () => void }).onClick();
    expect(otherCalls).toEqual([null]);
  });

  it("作家未解析（disabled）→ 两处「新建样本」都禁点（与页头按钮同口径，不当路障后静默 400）", () => {
    const group = oneGroup()[0];
    const html = renderHtml(
      <PracticeWorkGroup group={group} onCreateSample={noop} disabled />,
    );
    const index = html.indexOf("新建样本");
    const tag = html.slice(html.lastIndexOf("<button", index), html.indexOf(">", index));
    expect(tag).toContain("disabled");

    const list = PracticeList({ groups: oneGroup(), onCreateSample: noop, disabled: true });
    const groupElement = elements(list).find((el) => el.type === PracticeWorkGroup);
    expect((groupElement?.props as { disabled?: boolean }).disabled).toBe(true);
  });
});

describe("样本行（data-row：片段说明 + 状态徽标 + 相对时间）", () => {
  it("三态映射：未写稿 / 待点评 / 已点评（已点评用 mock hasFeedback: true 锁定）", () => {
    const cases = [
      [{ hasDraft: false, hasFeedback: false }, "未写稿"],
      [{ hasDraft: true, hasFeedback: false }, "待点评"],
      [{ hasDraft: true, hasFeedback: true }, "已点评"],
    ] as const;
    for (const [flags, label] of cases) {
      const html = renderHtml(<PracticeSampleRow sample={makeSample(flags)} />);
      expect(html, label).toContain(label);
      expect(html.match(/border-type-badge-border/g)).toHaveLength(1);
    }
  });

  it("行 = 片段说明（truncate）+ type-badge 徽标 + 相对时间（shared formatRelativeTime）", () => {
    const html = renderHtml(<PracticeSampleRow sample={makeSample()} />);
    expect(html).toContain("开头一段");
    expect(html).toContain("truncate");
    expect(html).toContain("border-type-badge-border");
    expect(html).toContain("5 分钟前");
  });

  it("片段说明留空 → 该段不占文本（徽标与时间照常在位）", () => {
    const html = renderHtml(<PracticeSampleRow sample={makeSample({ excerptLabel: "" })} />);
    expect(html).not.toContain("开头一段");
    expect(html).not.toContain("title=");
    expect(html).toContain("未写稿");
    expect(html).toContain("5 分钟前");
  });

  it("整行 = 进练习页的链接（`#/practice/:sampleId`）", () => {
    const html = renderHtml(<PracticeSampleRow sample={makeSample({ id: "ps-7" })} />);
    expect(html).toContain('<a href="#/practice/ps-7"');
    expect(html).toContain("hover:bg-muted");
  });
});