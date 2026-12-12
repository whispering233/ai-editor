import { beforeEach, describe, expect, it } from "vitest";

import {
  createDeductionSession,
  insertDeductionRound,
  listDeductionRounds,
} from "@whispering233/ai-editor-db";
import type { DeductionParams } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { getTool, validateToolArgs } from "../index.js";
import type { SubmitDeductionRoundArgs } from "../schemas/index.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-deduction-round-");

let sessionId: string;

const tool = getTool("submit_deduction_round")!;

beforeEach(() => {
  sessionId = createDeductionSession(temp.db, {
    name: "第一次推演",
    anchor: { kind: "outline", chapter_id: "ch-1" },
  }).id;
});

function params(overrides: Partial<DeductionParams> = {}): DeductionParams {
  return { chapter_count: 2, labels: [null, null, null], ...overrides };
}

function ctx(deduction?: ToolContext["deduction"]): ToolContext {
  return {
    db: temp.db,
    outlineDir: temp.dir,
    projectId: "proj-deduction-test",
    ...(deduction === undefined ? {} : { deduction }),
  };
}

function candidate(label: string, titles: string[]) {
  return { label, chapters: titles.map((title) => ({ title, summary: `${title}的计划摘要` })) };
}

function threeCandidates() {
  return [
    candidate("正面强攻", ["破城", "对决"]),
    candidate("暗中布局", ["潜伏", "合流"]),
    candidate("意外反转", ["背叛", "收网"]),
  ];
}

function submit(context: ToolContext, args: unknown) {
  const parsed = validateToolArgs(tool, args) as SubmitDeductionRoundArgs;
  return tool.run(context, parsed);
}

describe("submit_deduction_round", () => {
  it("合法三条：落库、details 含服务端生成的 id / ord、ack 不含候选正文", () => {
    const result = submit(ctx({ sessionId, params: params() }), { candidates: threeCandidates() });

    const stored = listDeductionRounds(temp.db, sessionId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toEqual(result.details);
    const candidates = result.details.candidates;
    expect(candidates).toHaveLength(3);
    expect(candidates.map((c) => c.ord)).toEqual([0, 1, 2]);
    expect(candidates.every((c) => c.id.startsWith("dc-"))).toBe(true);
    expect(candidates[0]?.chapters.map((chapter) => chapter.ord)).toEqual([0, 1]);
    expect(candidates[0]?.label).toBe("正面强攻");
    expect(result.details.params).toEqual(params());
    expect(result.details.parent_candidate_id).toBeNull();
    expect(result.ack).toContain("已提交 3 条候选");
    for (const chapter of threeCandidates().flatMap((c) => c.chapters)) {
      expect(result.ack).not.toContain(chapter.title);
    }
    for (const label of threeCandidates().map((c) => c.label)) {
      expect(result.ack).not.toContain(label);
    }
  });

  it("params.premise 随轮落档（故事前提只在 params JSON 内，不是独立列）", () => {
    const premise = "少年在末世醒来，只剩一枚铜钱";
    const result = submit(ctx({ sessionId, params: params({ premise }) }), { candidates: threeCandidates() });
    expect(result.details.params.premise).toBe(premise);
    expect(listDeductionRounds(temp.db, sessionId)[0]?.params.premise).toBe(premise);
  });

  it("候选数不是三条 → 参数校验失败（服务端不补齐也不截断）", () => {
    const three = threeCandidates();
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: three.slice(0, 2) })).toThrow();
    expect(() =>
      submit(ctx({ sessionId, params: params() }), { candidates: [...three, candidate("第四条", ["多出来的一章"])] }),
    ).toThrow();
    expect(listDeductionRounds(temp.db, sessionId)).toEqual([]);
  });

  it("候选自带 id / 章自带 ord → 参数校验失败（只收 label + chapters）", () => {
    const withCandidateId = threeCandidates().map((c, index) => (index === 0 ? { ...c, id: "dc-forged" } : c));
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: withCandidateId })).toThrow();

    const withChapterOrd = threeCandidates();
    withChapterOrd[0] = {
      label: withChapterOrd[0]!.label,
      chapters: withChapterOrd[0]!.chapters.map((chapter, index) => (index === 0 ? { ...chapter, ord: 7 } : chapter)),
    };
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: withChapterOrd })).toThrow();
    expect(listDeductionRounds(temp.db, sessionId)).toEqual([]);
  });

  it("章数超过本轮 params.chapter_count → 执行期失败且库不变（上界是每请求的，不是 schema）", () => {
    const tooLong = [candidate("正面强攻", ["一", "二", "三"]), candidate("暗中布局", ["一", "二"]), candidate("意外反转", ["一"])];
    expect(() => submit(ctx({ sessionId, params: params({ chapter_count: 2 }) }), { candidates: tooLong })).toThrow(
      /超出本轮 chapter_count=2/,
    );
    expect(listDeductionRounds(temp.db, sessionId)).toEqual([]);
  });

  it("空标签 / 纯空白标签 / 超长标签 → 失败且库不变", () => {
    const emptyLabel = threeCandidates();
    emptyLabel[1] = { ...emptyLabel[1]!, label: "" };
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: emptyLabel })).toThrow();

    const blankLabel = threeCandidates();
    blankLabel[1] = { ...blankLabel[1]!, label: "   " };
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: blankLabel })).toThrow(/label 为空/);

    const longLabel = threeCandidates();
    longLabel[1] = { ...longLabel[1]!, label: "长".repeat(25) };
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: longLabel })).toThrow();
    expect(listDeductionRounds(temp.db, sessionId)).toEqual([]);
  });

  it("ToolContext.deduction 缺失 → 抛错（工具只应在推演会话里被调用）", () => {
    expect(() => submit(ctx(), { candidates: threeCandidates() })).toThrow(/ToolContext\.deduction 缺失/);
    expect(listDeductionRounds(temp.db, sessionId)).toEqual([]);
  });

  it("推演不存在 → 抛错（不落孤儿轮次）", () => {
    expect(() => submit(ctx({ sessionId: "dd-missing", params: params() }), { candidates: threeCandidates() })).toThrow(
      /推演不存在/,
    );
  });

  it("replace_round_id = 叶子轮：同事务删旧写新（总数不变、旧 id 消失）", () => {
    const first = submit(ctx({ sessionId, params: params() }), { candidates: threeCandidates() });
    const replacement = submit(
      ctx({ sessionId, params: params({ labels: ["正面强攻", "改过的第二格", null] }), replaceRoundId: first.details.id }),
      { candidates: threeCandidates() },
    );

    const stored = listDeductionRounds(temp.db, sessionId);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(replacement.details.id);
    expect(stored.some((round) => round.id === first.details.id)).toBe(false);
    expect(replacement.ack).toContain("第 1 轮");
    expect(replacement.details.params.labels).toEqual(["正面强攻", "改过的第二格", null]);
  });

  it("replace_round_id = 非叶子轮 → 抛错且库不变（不产生半截状态）", () => {
    const first = submit(ctx({ sessionId, params: params() }), { candidates: threeCandidates() });
    insertDeductionRound(temp.db, {
      sessionId,
      parentCandidateId: first.details.candidates[0]!.id,
      params: params(),
      candidates: [{ label: "继续", chapters: [{ title: "后续", summary: "继续往下" }] }],
    });
    const before = listDeductionRounds(temp.db, sessionId);

    expect(() =>
      submit(ctx({ sessionId, params: params(), replaceRoundId: first.details.id }), { candidates: threeCandidates() }),
    ).toThrow(/不是叶子轮/);
    expect(listDeductionRounds(temp.db, sessionId)).toEqual(before);
  });

  it("replace_round_id 属于别的推演 → 抛错且两边库都不变", () => {
    const otherSessionId = createDeductionSession(temp.db, {
      name: "另一次推演",
      anchor: { kind: "outline", chapter_id: "ch-2" },
    }).id;
    const foreign = insertDeductionRound(temp.db, {
      sessionId: otherSessionId,
      params: params(),
      candidates: [{ label: "别人的轮次", chapters: [{ title: "别人的章", summary: "" }] }],
    });

    expect(() =>
      submit(ctx({ sessionId, params: params(), replaceRoundId: foreign.id }), { candidates: threeCandidates() }),
    ).toThrow(/不属于本推演/);
    expect(listDeductionRounds(temp.db, sessionId)).toEqual([]);
    expect(listDeductionRounds(temp.db, otherSessionId)).toEqual([foreign]);
  });

  it("tags 走 shared nodeTagsSchema（超条数 / 空串被拒）", () => {
    const tooManyTags = threeCandidates();
    tooManyTags[0] = {
      label: tooManyTags[0]!.label,
      chapters: [{ title: "破城", summary: "", tags: ["主线", "暗线", "支线", "友情", "爱情", "亲情"] }],
    };
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: tooManyTags })).toThrow(/tags 非法/);
    expect(listDeductionRounds(temp.db, sessionId)).toEqual([]);

    const legalTags = threeCandidates();
    legalTags[0] = {
      label: legalTags[0]!.label,
      chapters: [{ title: "破城", summary: "", tags: ["主线"] }],
    };
    const result = submit(ctx({ sessionId, params: params() }), { candidates: legalTags });
    expect(result.details.candidates[0]?.chapters).toEqual([{ ord: 0, title: "破城", summary: "", tags: ["主线"] }]);
  });
});