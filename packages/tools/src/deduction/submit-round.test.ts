// 提交工具测试：submit_deduction_round（剧情推演）
// 覆盖：合法三条（落库 + details 含服务端生成的 id / ord + ack 不含候选正文）/ 候选数非三条被拒 /
// 候选自带 id、章自带 ord 被拒 / 章数超本轮 chapter_count 被拒且库不变 / 空标签与超长标签被拒 /
// ToolContext.deduction 缺失即抛错 / 重跑替换叶子轮（旧轮删除、新轮写入）/ 非叶子轮与跨推演被拒且库不变 /
// 推演不存在即抛错。
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  closeDatabase,
  createDeductionSession,
  insertDeductionRound,
  listDeductionRounds,
  openDatabase,
  type Db,
} from "@whispering233/ai-editor-db";
import type { DeductionParams } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { getTool, validateToolArgs } from "../index.js";
import type { SubmitDeductionRoundArgs } from "../schemas/index.js";

let dir: string;
let db: Db;
let sessionId: string;

const tool = getTool("submit_deduction_round")!;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-tools-deduction-round-"));
  db = openDatabase(join(dir, "data.db"));
  sessionId = createDeductionSession(db, {
    name: "第一次推演",
    anchor: { kind: "outline", chapter_id: "ch-1" },
  }).id;
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

/** 本轮参数（缺省 2 章；三格标签留空 = 让 AI 自定） */
function params(overrides: Partial<DeductionParams> = {}): DeductionParams {
  return { chapter_count: 2, labels: [null, null, null], ...overrides };
}

/** 工具上下文：推演上下文按需注入（缺省 = 普通聊天装配，该工具不该被调到） */
function ctx(deduction?: ToolContext["deduction"]): ToolContext {
  return {
    db,
    outlineDir: dir,
    projectId: "proj-deduction-test",
    ...(deduction === undefined ? {} : { deduction }),
  };
}

/** 一条候选（章只有 title / summary —— 模型能给的形状） */
function candidate(label: string, titles: string[]) {
  return { label, chapters: titles.map((title) => ({ title, summary: `${title}的计划摘要` })) };
}

/** 三条合法候选（每候选 2 章 = 缺省 chapter_count） */
function threeCandidates() {
  return [
    candidate("正面强攻", ["破城", "对决"]),
    candidate("暗中布局", ["潜伏", "合流"]),
    candidate("意外反转", ["背叛", "收网"]),
  ];
}

/** 走真实入口：先按注册表 schema 校验参数（与 executor 同一路径），再执行 */
function submit(context: ToolContext, args: unknown) {
  const parsed = validateToolArgs(tool, args) as SubmitDeductionRoundArgs;
  return tool.run(context, parsed);
}

describe("submit_deduction_round", () => {
  it("合法三条：落库、details 含服务端生成的 id / ord、ack 不含候选正文", () => {
    const result = submit(ctx({ sessionId, params: params() }), { candidates: threeCandidates() });

    const stored = listDeductionRounds(db, sessionId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toEqual(result.details);
    // 服务端生成：候选 id + 候选内序号 / 章内序号（模型不得提供）
    const candidates = result.details.candidates;
    expect(candidates).toHaveLength(3);
    expect(candidates.map((c) => c.ord)).toEqual([0, 1, 2]);
    expect(candidates.every((c) => c.id.startsWith("dc-"))).toBe(true);
    expect(candidates[0]?.chapters.map((chapter) => chapter.ord)).toEqual([0, 1]);
    expect(candidates[0]?.label).toBe("正面强攻");
    // 本轮参数原样随轮落档
    expect(result.details.params).toEqual(params());
    expect(result.details.parent_candidate_id).toBeNull();
    // content 只给一句 ack：任何章标题都不得出现在回填模型的文本里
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
    expect(listDeductionRounds(db, sessionId)[0]?.params.premise).toBe(premise);
  });

  it("候选数不是三条 → 参数校验失败（服务端不补齐也不截断）", () => {
    const three = threeCandidates();
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: three.slice(0, 2) })).toThrow();
    expect(() =>
      submit(ctx({ sessionId, params: params() }), { candidates: [...three, candidate("第四条", ["多出来的一章"])] }),
    ).toThrow();
    expect(listDeductionRounds(db, sessionId)).toEqual([]);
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
    expect(listDeductionRounds(db, sessionId)).toEqual([]);
  });

  it("章数超过本轮 params.chapter_count → 执行期失败且库不变（上界是每请求的，不是 schema）", () => {
    const tooLong = [candidate("正面强攻", ["一", "二", "三"]), candidate("暗中布局", ["一", "二"]), candidate("意外反转", ["一"])];
    expect(() => submit(ctx({ sessionId, params: params({ chapter_count: 2 }) }), { candidates: tooLong })).toThrow(
      /超出本轮 chapter_count=2/,
    );
    expect(listDeductionRounds(db, sessionId)).toEqual([]);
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
    expect(listDeductionRounds(db, sessionId)).toEqual([]);
  });

  it("ToolContext.deduction 缺失 → 抛错（工具只应在推演会话里被调用）", () => {
    expect(() => submit(ctx(), { candidates: threeCandidates() })).toThrow(/ToolContext\.deduction 缺失/);
    expect(listDeductionRounds(db, sessionId)).toEqual([]);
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

    const stored = listDeductionRounds(db, sessionId);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(replacement.details.id);
    expect(stored.some((round) => round.id === first.details.id)).toBe(false);
    // 被替换的轮让出位置：新轮仍是第 1 轮
    expect(replacement.ack).toContain("第 1 轮");
    expect(replacement.details.params.labels).toEqual(["正面强攻", "改过的第二格", null]);
  });

  it("replace_round_id = 非叶子轮 → 抛错且库不变（不产生半截状态）", () => {
    const first = submit(ctx({ sessionId, params: params() }), { candidates: threeCandidates() });
    // 下游轮次挂在第 1 轮第 1 条候选上 ⇒ 第 1 轮不再是叶子轮
    insertDeductionRound(db, {
      sessionId,
      parentCandidateId: first.details.candidates[0]!.id,
      params: params(),
      candidates: [{ label: "继续", chapters: [{ title: "后续", summary: "继续往下" }] }],
    });
    const before = listDeductionRounds(db, sessionId);

    expect(() =>
      submit(ctx({ sessionId, params: params(), replaceRoundId: first.details.id }), { candidates: threeCandidates() }),
    ).toThrow(/不是叶子轮/);
    expect(listDeductionRounds(db, sessionId)).toEqual(before);
  });

  it("replace_round_id 属于别的推演 → 抛错且两边库都不变", () => {
    const otherSessionId = createDeductionSession(db, {
      name: "另一次推演",
      anchor: { kind: "outline", chapter_id: "ch-2" },
    }).id;
    const foreign = insertDeductionRound(db, {
      sessionId: otherSessionId,
      params: params(),
      candidates: [{ label: "别人的轮次", chapters: [{ title: "别人的章", summary: "" }] }],
    });

    expect(() =>
      submit(ctx({ sessionId, params: params(), replaceRoundId: foreign.id }), { candidates: threeCandidates() }),
    ).toThrow(/不属于本推演/);
    expect(listDeductionRounds(db, sessionId)).toEqual([]);
    expect(listDeductionRounds(db, otherSessionId)).toEqual([foreign]);
  });

  it("tags 走 shared nodeTagsSchema（超条数 / 空串被拒）", () => {
    const tooManyTags = threeCandidates();
    tooManyTags[0] = {
      label: tooManyTags[0]!.label,
      chapters: [{ title: "破城", summary: "", tags: ["主线", "暗线", "支线", "友情", "爱情", "亲情"] }],
    };
    expect(() => submit(ctx({ sessionId, params: params() }), { candidates: tooManyTags })).toThrow(/tags 非法/);
    expect(listDeductionRounds(db, sessionId)).toEqual([]);

    const legalTags = threeCandidates();
    legalTags[0] = {
      label: legalTags[0]!.label,
      chapters: [{ title: "破城", summary: "", tags: ["主线"] }],
    };
    const result = submit(ctx({ sessionId, params: params() }), { candidates: legalTags });
    expect(result.details.candidates[0]?.chapters).toEqual([{ ord: 0, title: "破城", summary: "", tags: ["主线"] }]);
  });
});