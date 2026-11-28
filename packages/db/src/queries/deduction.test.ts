// 卡 K2 剧情推演 helper 读写测试（deduction_sessions / deduction_rounds / deduction_drafts，2026-11）
// 覆盖：会话 CRUD（列表按 updated_at 倒序、改名推进版本戳、删会话连同轮次且不碰 draft）/
// 轮次追加与按 session 读回（created_at 升序、候选 id 与 ord 由本层生成、选中覆盖、删除幂等）/
// 副大纲 CRUD（改名 / 整替 chapters / 已提升只读）/ markDeductionDraftPromoted 的幂等守卫 /
// 坏 JSON 行不打挂列表（对象列降级 null、数组列降级 []）
//
// 注：坏 JSON 行只能用直写构造（写入口只会序列化出合法 JSON）。
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { DeductionAnchor, DeductionParams } from "@whispering233/ai-editor-shared";
import { closeDatabase, openDatabase, type Db } from "../connection.js";
import {
  createDeductionDraft,
  createDeductionSession,
  deleteDeductionDraft,
  deleteDeductionRound,
  deleteDeductionSession,
  getDeductionDraft,
  getDeductionSession,
  insertDeductionRound,
  listDeductionDrafts,
  listDeductionRounds,
  listDeductionSessions,
  markDeductionDraftPromoted,
  renameDeductionSession,
  setSelectedCandidate,
  updateDeductionDraft,
} from "./deduction.js";

let dir: string;
let db: Db;

const T1 = "2026-11-01T00:00:00Z";
const T2 = "2026-11-02T00:00:00Z";

const OUTLINE_ANCHOR: DeductionAnchor = { kind: "outline", chapter_id: "ch-1" };
const DRAFT_ANCHOR: DeductionAnchor = { kind: "draft", draft_id: "df-up", chapter_id: "ch-up-1" };

/** 两章一轮的参数快照（章数落在 shared 区间内；labels 三格可留空 = 让 AI 自定） */
const PARAMS: DeductionParams = { chapter_count: 2, labels: [null, "反转", null] };

/** 一条候选入参（无 id / 无 ord——由 insertDeductionRound 生成） */
function candidateInput(label: string, titles: string[]) {
  return { label, chapters: titles.map((title) => ({ title, summary: `${title}的计划摘要` })) };
}

/** 直查行数（绕过 helper，验证落库形态而非 helper 自说自话） */
function countSessions(): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM deduction_sessions").get() as { c: number }).c;
}
function countRounds(): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM deduction_rounds").get() as { c: number }).c;
}

/** 直写时间戳（helper 内部取当前时刻，同毫秒会并列——排序测试用已知时间戳构造确定次序） */
function setSessionUpdatedAt(id: string, t: string): void {
  db.prepare("UPDATE deduction_sessions SET updated_at = ? WHERE id = ?").run(t, id);
}
function setDraftUpdatedAt(id: string, t: string): void {
  db.prepare("UPDATE deduction_drafts SET updated_at = ? WHERE id = ?").run(t, id);
}
function setRoundCreatedAt(id: string, t: string): void {
  db.prepare("UPDATE deduction_rounds SET created_at = ? WHERE id = ?").run(t, id);
}

// 直写坏值（只为构造坏 JSON 行；合法写入一律走 helper）
function corruptSessionAnchor(id: string, raw: string): void {
  db.prepare("UPDATE deduction_sessions SET anchor = ? WHERE id = ?").run(raw, id);
}
function corruptRoundParams(id: string, raw: string): void {
  db.prepare("UPDATE deduction_rounds SET params = ? WHERE id = ?").run(raw, id);
}
function corruptRoundCandidates(id: string, raw: string): void {
  db.prepare("UPDATE deduction_rounds SET candidates = ? WHERE id = ?").run(raw, id);
}
function corruptDraftChapters(id: string, raw: string): void {
  db.prepare("UPDATE deduction_drafts SET chapters = ? WHERE id = ?").run(raw, id);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-db-deduction-"));
  db = openDatabase(join(dir, "data.db"));
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

describe("推演会话（deduction_sessions）", () => {
  it("建会话：id 前缀 dd-、anchor 原样往返、created_at = updated_at、初始轮次为空", () => {
    const session = createDeductionSession(db, { name: "从第三章推演", anchor: OUTLINE_ANCHOR });

    expect(session.id).toMatch(/^dd-/);
    expect(session).toMatchObject({ name: "从第三章推演", anchor: OUTLINE_ANCHOR });
    expect(session.created_at).toBe(session.updated_at);
 // 详情按 id 取回（存储形态，anchor 已是对象）
    expect(getDeductionSession(db, session.id)).toEqual(session);
    expect(getDeductionSession(db, "dd-missing")).toBeNull();
    expect(listDeductionRounds(db, session.id)).toEqual([]);

 // draft 起点同样合法（可从副大纲继续推演）
    const fromDraft = createDeductionSession(db, { name: "继续推演", anchor: DRAFT_ANCHOR });
    expect(getDeductionSession(db, fromDraft.id)?.anchor).toEqual(DRAFT_ANCHOR);
    expect(countSessions()).toBe(2);
  });

  it("列表按 updated_at 倒序（同值用 id 升序兜底），与 rail 排序同口径", () => {
    const a = createDeductionSession(db, { name: "推演甲", anchor: OUTLINE_ANCHOR });
    const b = createDeductionSession(db, { name: "推演乙", anchor: OUTLINE_ANCHOR });
    const c = createDeductionSession(db, { name: "推演丙", anchor: OUTLINE_ANCHOR });
    setSessionUpdatedAt(a.id, T1);
    setSessionUpdatedAt(b.id, T2);
    setSessionUpdatedAt(c.id, T2);

    const ids = listDeductionSessions(db).map((s) => s.id);
    expect(ids.slice(0, 2)).toEqual([b.id, c.id].sort()); // 同刻按 id 升序
    expect(ids[2]).toBe(a.id);
  });

  it("改名：name 落库、updated_at 推进、anchor 不动；不存在返回 null 且不写任何行", () => {
    const session = createDeductionSession(db, { name: "旧名", anchor: OUTLINE_ANCHOR });
    db.prepare("UPDATE deduction_sessions SET updated_at = ? WHERE id = ?").run(T1, session.id);

    const renamed = renameDeductionSession(db, session.id, "新名");
    expect(renamed).not.toBeNull();

    const fresh = getDeductionSession(db, session.id)!;
    expect(fresh.name).toBe("新名");
    expect(fresh.updated_at).toBe(renamed!.updatedAt);
    expect(fresh.updated_at).not.toBe(T1); // 版本戳推进
    expect(fresh.anchor).toEqual(OUTLINE_ANCHOR); // 起点创建后不可改

    expect(renameDeductionSession(db, "dd-missing", "新名")).toBeNull();
    expect(countSessions()).toBe(1);
  });

  it("删会话：物理删且连同该会话的轮次（同事务）；不碰 draft；重复删幂等返回 false", () => {
    const target = createDeductionSession(db, { name: "要删的", anchor: OUTLINE_ANCHOR });
    const other = createDeductionSession(db, { name: "留着的", anchor: OUTLINE_ANCHOR });
    insertDeductionRound(db, {
      sessionId: target.id,
      params: PARAMS,
      candidates: [candidateInput("甲", ["一"]), candidateInput("乙", ["二"]), candidateInput("丙", ["三"])],
    });
    insertDeductionRound(db, {
      sessionId: other.id,
      params: PARAMS,
      candidates: [candidateInput("甲", ["一"]), candidateInput("乙", ["二"]), candidateInput("丙", ["三"])],
    });
    const draft = createDeductionDraft(db, {
      name: "锚在本树的副大纲",
      anchor: OUTLINE_ANCHOR,
      chapters: [{ id: "ch-gen-1", title: "生成章", summary: "" }],
    });
    expect(countRounds()).toBe(2);

    expect(deleteDeductionSession(db, target.id)).toBe(true);
    expect(listDeductionRounds(db, target.id)).toEqual([]); // 轮次随会话消失
    expect(listDeductionRounds(db, other.id)).toHaveLength(1); // 别的会话的轮次不动
    expect(getDeductionSession(db, other.id)).not.toBeNull();
    expect(getDeductionDraft(db, draft.id)).not.toBeNull(); // draft 与树脱钩：不级联删

    expect(deleteDeductionSession(db, target.id)).toBe(false);
  });
});

describe("轮次（deduction_rounds）", () => {
  it("追加轮次：id 前缀 dr-、候选 id 前缀 dc-、候选与章内 ord 按数组序归一（0-based）、根轮 parent = null", () => {
    const session = createDeductionSession(db, { name: "推演", anchor: OUTLINE_ANCHOR });

    const round = insertDeductionRound(db, {
      sessionId: session.id,
      params: PARAMS,
      candidates: [candidateInput("甲", ["一", "二"]), candidateInput("乙", ["三"]), candidateInput("丙", ["四"])],
    });

    expect(round.id).toMatch(/^dr-/);
    expect(round.session_id).toBe(session.id);
    expect(round.parent_candidate_id).toBeNull(); // 缺省 = 根轮
    expect(round.selected_candidate_id).toBeNull(); // 未选
    expect(round.params).toEqual(PARAMS);
    expect(round.candidates.map((c) => c.ord)).toEqual([0, 1, 2]);
    expect(round.candidates.map((c) => c.label)).toEqual(["甲", "乙", "丙"]);
    for (const candidate of round.candidates) expect(candidate.id).toMatch(/^dc-/);
    expect(round.candidates[0]!.chapters.map((c) => c.ord)).toEqual([0, 1]);
    expect(round.candidates[0]!.chapters[0]!.title).toBe("一");

 // 读回同一份（存储形态一致——写入返回值不是自说自话）
    expect(listDeductionRounds(db, session.id)).toEqual([round]);
  });

  it("按 session 读回：按 created_at 升序（同毫秒按插入序），别的会话的轮次不混入", () => {
    const session = createDeductionSession(db, { name: "推演", anchor: OUTLINE_ANCHOR });
    const other = createDeductionSession(db, { name: "另一个", anchor: OUTLINE_ANCHOR });
    const candidates = [candidateInput("甲", ["一"]), candidateInput("乙", ["二"]), candidateInput("丙", ["三"])];
    const first = insertDeductionRound(db, { sessionId: session.id, params: PARAMS, candidates });
    const second = insertDeductionRound(db, {
      sessionId: session.id,
      parentCandidateId: first.candidates[0]!.id,
      params: PARAMS,
      candidates,
    });
    insertDeductionRound(db, { sessionId: other.id, params: PARAMS, candidates });
 // 后写入的那轮反而更早（排序键是 created_at，不是插入序）
    setRoundCreatedAt(first.id, T2);
    setRoundCreatedAt(second.id, T1);

    const rounds = listDeductionRounds(db, session.id);
    expect(rounds.map((r) => r.id)).toEqual([second.id, first.id]);
    expect(rounds[0]!.parent_candidate_id).toBe(first.candidates[0]!.id); // 树靠这列重建
    expect(rounds[1]!.parent_candidate_id).toBeNull();
  });

  it("选中：只写 selected_candidate_id（同轮多次选中只留最后一次）；轮次不存在返回 false、不抛错", () => {
    const session = createDeductionSession(db, { name: "推演", anchor: OUTLINE_ANCHOR });
    const round = insertDeductionRound(db, {
      sessionId: session.id,
      params: PARAMS,
      candidates: [candidateInput("甲", ["一"]), candidateInput("乙", ["二"]), candidateInput("丙", ["三"])],
    });
    db.prepare("UPDATE deduction_rounds SET created_at = ? WHERE id = ?").run(T1, round.id);

    expect(setSelectedCandidate(db, round.id, round.candidates[1]!.id)).toBe(true);
    const afterFirst = listDeductionRounds(db, session.id)[0]!;
    expect(afterFirst.selected_candidate_id).toBe(round.candidates[1]!.id);
    expect(afterFirst.created_at).toBe(T1); // 选中不改排序键

    expect(setSelectedCandidate(db, round.id, round.candidates[2]!.id)).toBe(true);
    expect(listDeductionRounds(db, session.id)[0]!.selected_candidate_id).toBe(round.candidates[2]!.id);
 // 候选本体不可变（选中不改 candidates）
    expect(listDeductionRounds(db, session.id)[0]!.candidates).toEqual(round.candidates);

    expect(setSelectedCandidate(db, "dr-missing", round.candidates[0]!.id)).toBe(false);
  });

  it("删除轮次：物理删、幂等（重跑「替换本轮」的一半，叶子轮守卫在写入侧）", () => {
    const session = createDeductionSession(db, { name: "推演", anchor: OUTLINE_ANCHOR });
    const round = insertDeductionRound(db, {
      sessionId: session.id,
      params: PARAMS,
      candidates: [candidateInput("甲", ["一"]), candidateInput("乙", ["二"]), candidateInput("丙", ["三"])],
    });

    expect(deleteDeductionRound(db, round.id)).toBe(true);
    expect(listDeductionRounds(db, session.id)).toEqual([]);
    expect(getDeductionSession(db, session.id)).not.toBeNull(); // 会话本身不动
    expect(deleteDeductionRound(db, round.id)).toBe(false);
  });

  it("坏 JSON 行不打挂读取：params 降级 null、candidates 降级 []（同 delta.ts parseChanges 先例）", () => {
    const session = createDeductionSession(db, { name: "推演", anchor: OUTLINE_ANCHOR });
    const candidates = [candidateInput("甲", ["一"]), candidateInput("乙", ["二"]), candidateInput("丙", ["三"])];
    const broken = insertDeductionRound(db, { sessionId: session.id, params: PARAMS, candidates });
    const brokenArray = insertDeductionRound(db, { sessionId: session.id, params: PARAMS, candidates });
    const good = insertDeductionRound(db, { sessionId: session.id, params: PARAMS, candidates });
    setRoundCreatedAt(broken.id, T1);
    setRoundCreatedAt(brokenArray.id, T1);
    setRoundCreatedAt(good.id, T2);
    corruptRoundParams(broken.id, "{ 不是 JSON");
    corruptRoundCandidates(broken.id, "not-json");
    corruptRoundCandidates(brokenArray.id, '{"oops":true}'); // 合法 JSON 但不是数组

    const rounds = listDeductionRounds(db, session.id); // 不抛错
    expect(rounds).toHaveLength(3);
    expect(rounds[0]!).toMatchObject({ id: broken.id, params: null, candidates: [] });
    expect(rounds[1]!).toMatchObject({ id: brokenArray.id, params: PARAMS, candidates: [] });
    expect(rounds[2]!).toMatchObject({ id: good.id, params: PARAMS, candidates: good.candidates });
  });

  it("会话的坏 anchor 同样降级 null（不抛错）", () => {
    const session = createDeductionSession(db, { name: "推演", anchor: OUTLINE_ANCHOR });
    corruptSessionAnchor(session.id, "[[[");
    expect(listDeductionSessions(db)[0]!.anchor).toBeNull();
    expect(getDeductionSession(db, session.id)!.anchor).toBeNull();
  });
});

describe("副大纲（deduction_drafts）", () => {
  it("建副大纲：id 前缀 df-、promoted_at = null、chapters 原样往返（章 id 由调用方传入，本层不生成）", () => {
    const draft = createDeductionDraft(db, {
      name: "通往结局的一条路",
      anchor: DRAFT_ANCHOR,
      chapters: [
        { id: "ch-gen-1", title: "雪夜", summary: "主角出城", function: "turn", tags: ["主线"] },
        { id: "ch-gen-2", title: "断桥", summary: "" },
      ],
    });

    expect(draft.id).toMatch(/^df-/);
    expect(draft.promoted_at).toBeNull();
    expect(draft.created_at).toBe(draft.updated_at);
    expect(getDeductionDraft(db, draft.id)).toEqual(draft);
    expect(getDeductionDraft(db, "df-missing")).toBeNull();
 // 详情读回的章 id 就是传入的最终 id（提升时原样写入 outline.json，不重新分配）
    expect(getDeductionDraft(db, draft.id)!.chapters.map((c) => c.id)).toEqual(["ch-gen-1", "ch-gen-2"]);
  });

  it("列表按 updated_at 倒序；改名只动 name（chapters 原样保留）；chapters 给出即整体替换", () => {
    const a = createDeductionDraft(db, {
      name: "副大纲甲",
      anchor: OUTLINE_ANCHOR,
      chapters: [{ id: "ch-a-1", title: "一", summary: "" }],
    });
    const b = createDeductionDraft(db, {
      name: "副大纲乙",
      anchor: OUTLINE_ANCHOR,
      chapters: [{ id: "ch-b-1", title: "一", summary: "" }],
    });
    setDraftUpdatedAt(a.id, T1);
    setDraftUpdatedAt(b.id, T2);
    expect(listDeductionDrafts(db).map((d) => d.id)).toEqual([b.id, a.id]);

 // 省略 chapters = 不改（部分更新口径同 practice 的 brief）
    const renamed = updateDeductionDraft(db, a.id, { name: "改名后的甲" });
    expect(renamed).not.toBeNull();
    const afterRename = getDeductionDraft(db, a.id)!;
    expect(afterRename.name).toBe("改名后的甲");
    expect(afterRename.chapters.map((c) => c.id)).toEqual(["ch-a-1"]);
    expect(afterRename.updated_at).toBe(renamed!.updatedAt);

 // chapters 给出即整体替换（合并 / 缺省章 = 删除由写入侧算好后传入）
    const replaced = updateDeductionDraft(db, a.id, {
      chapters: [
        { id: "ch-a-1", title: "一（改）", summary: "新摘要" },
        { id: "ch-a-2", title: "二", summary: "" },
      ],
    });
    expect(replaced).not.toBeNull();
    const afterReplace = getDeductionDraft(db, a.id)!;
    expect(afterReplace.name).toBe("改名后的甲"); // name 省略 = 保留
    expect(afterReplace.chapters.map((c) => c.id)).toEqual(["ch-a-1", "ch-a-2"]);
    expect(afterReplace.chapters[0]!.title).toBe("一（改）");

    expect(updateDeductionDraft(db, "df-missing", { name: "x" })).toBeNull();
    expect(listDeductionDrafts(db)).toHaveLength(2);
  });

  it("标记已提升：promoted_at 落库（带 promoted_at IS NULL 守卫）；二次调用不覆盖、已提升后拒绝再编辑", () => {
    const draft = createDeductionDraft(db, {
      name: "副大纲",
      anchor: OUTLINE_ANCHOR,
      chapters: [{ id: "ch-gen-1", title: "一", summary: "" }],
    });

    expect(markDeductionDraftPromoted(db, draft.id, T1)).toBe(true);
    const promoted = getDeductionDraft(db, draft.id)!;
    expect(promoted.promoted_at).toBe(T1);
    expect(promoted.updated_at).toBe(T1);

 // 幂等守卫：重试 / 重复点击不得改写第一次的落地时刻
    expect(markDeductionDraftPromoted(db, draft.id, T2)).toBe(false);
    expect(getDeductionDraft(db, draft.id)!.promoted_at).toBe(T1);

 // 已提升 ⇒ 只读（否则改了生成章会与 outline.json 里同 id 的副本静默分叉）
    expect(updateDeductionDraft(db, draft.id, { name: "想改" })).toBeNull();
    expect(updateDeductionDraft(db, draft.id, { chapters: [] })).toBeNull();
    const untouched = getDeductionDraft(db, draft.id)!;
    expect(untouched.name).toBe("副大纲");
    expect(untouched.chapters).toHaveLength(1);

    expect(markDeductionDraftPromoted(db, "df-missing", T1)).toBe(false);
  });

  it("删副大纲：物理删、幂等；锚在它的下游 draft 不级联删（锚点破损在读取侧呈现）", () => {
    const upstream = createDeductionDraft(db, {
      name: "上游",
      anchor: OUTLINE_ANCHOR,
      chapters: [{ id: "ch-up-1", title: "一", summary: "" }],
    });
    const downstream = createDeductionDraft(db, {
      name: "下游",
      anchor: { kind: "draft", draft_id: upstream.id, chapter_id: "ch-up-1" },
      chapters: [{ id: "ch-down-1", title: "二", summary: "" }],
    });

    expect(deleteDeductionDraft(db, upstream.id)).toBe(true);
    expect(getDeductionDraft(db, upstream.id)).toBeNull();
    expect(getDeductionDraft(db, downstream.id)?.anchor).toMatchObject({ kind: "draft", draft_id: upstream.id });
    expect(deleteDeductionDraft(db, upstream.id)).toBe(false);
  });

  it("坏 chapters 行降级 []（不打挂列表）", () => {
    const draft = createDeductionDraft(db, {
      name: "副大纲",
      anchor: OUTLINE_ANCHOR,
      chapters: [{ id: "ch-gen-1", title: "一", summary: "" }],
    });
    corruptDraftChapters(draft.id, "坏值");

    const listed = listDeductionDrafts(db);
    expect(listed).toHaveLength(1);
    expect(listed[0]!.chapters).toEqual([]);
    expect(getDeductionDraft(db, draft.id)!.chapters).toEqual([]);
  });
});