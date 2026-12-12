import { describe, expect, it } from "vitest";

import type { EntityRow, OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { createEntity, createRelation, getEntity, softDeleteEntity, upsertDocument } from "@whispering233/ai-editor-db";
import { findOutlineNode, readOutlineFile, writeOutlineFile, writeProjectFile } from "@whispering233/ai-editor-db";
import { computeHookHealth, runAnalyzeHookHealth, runDetectHookConflicts, runFindHookOpportunities, runSuggestHookPayoff, runTraceHookLifecycle } from "./hook.js";
import { AbortedError, buildChapterIndex } from "./utils.js";
import type { HookRecord } from "./hook.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-hook-");

const T0 = "2026-08-01T10:00:00Z";

function seedOutlineTree(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: 1,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: T0,
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: T0,
            children: [
              { id: "sc-1", type: "scene", title: "场景一", updated_at: T0 },
              { id: "sc-2", type: "scene", title: "场景二", updated_at: T0 },
            ],
          },
          {
            id: "ch-2",
            type: "chapter",
            title: "第二章",
            updated_at: T0,
            children: [
              { id: "sc-3", type: "scene", title: "场景三", updated_at: T0 },
              { id: "sc-4", type: "scene", title: "场景四", updated_at: T0 },
            ],
          },
          {
            id: "ch-3",
            type: "chapter",
            title: "第三章",
            updated_at: T0,
            children: [
              { id: "sc-5", type: "scene", title: "场景五", updated_at: T0 },
              { id: "sc-6", type: "scene", title: "场景六", updated_at: T0 },
            ],
          },
        ],
      },
    ],
  };
}

function makeCtx(): ToolContext {
  return { db: temp.db, outlineDir: temp.dir, projectId: "proj-test" };
}

function seedBase(currentPosition: string | null = "sc-5"): void {
  writeOutlineFile(temp.dir, seedOutlineTree());
  writeProjectFile(temp.dir, {
    id: "proj-test",
    name: "测试书",
    language: "zh",
    schema_version: 1,
    current_position: currentPosition,
    created_at: T0,
    updated_at: T0,
  });
}

function makeHook(name: string, data: Record<string, unknown>): string {
  return createEntity(temp.db, { type: "hook", name, data }).id;
}

function plant(hookId: string, nodeId: string): void {
  createRelation(temp.db, { sourceType: "outline_node", sourceId: nodeId, targetType: "hook", targetId: hookId, relationType: "plants" }, temp.dir);
}
function advance(hookId: string, nodeId: string): void {
  createRelation(temp.db, { sourceType: "outline_node", sourceId: nodeId, targetType: "hook", targetId: hookId, relationType: "advances" }, temp.dir);
}
function resolve(hookId: string, nodeId: string): void {
  createRelation(temp.db, { sourceType: "outline_node", sourceId: nodeId, targetType: "hook", targetId: hookId, relationType: "resolves" }, temp.dir);
}
function depend(hookA: string, hookB: string): void {
  createRelation(temp.db, { sourceType: "hook", sourceId: hookA, targetType: "hook", targetId: hookB, relationType: "depends_on" }, temp.dir);
}

function expectDataUnchanged(hookId: string, before: Record<string, unknown>): void {
  const after = getEntity(temp.db, hookId)!.data;
  expect(JSON.stringify(after)).toBe(JSON.stringify(before));
}

function makeRecord(entity: EntityRow, relations: { plants?: string[]; advances?: string[]; resolves?: string[] } = {}): HookRecord {
  const rel = (nodeId: string, relationType: string) =>
    ({ sourceType: "outline_node", sourceId: nodeId, targetType: "hook", targetId: entity.id, relationType } as never);
  return {
    entity,
    plants: (relations.plants ?? []).map((n) => rel(n, "plants")),
    advances: (relations.advances ?? []).map((n) => rel(n, "advances")),
    resolves: (relations.resolves ?? []).map((n) => rel(n, "resolves")),
    dependsOn: [],
    dependedOnBy: [],
  };
}

describe("computeHookHealth", () => {
  it("age/dormancy/stale/overdue：显式 half_life + advances 跨章推进（dormancy 重置）", () => {
    seedBase("sc-5");
    const hook = getEntity(temp.db, makeHook("身世之谜", { status: "progressing", half_life: 2 }))!;
    const chapterIndex = buildChapterIndex(makeCtx());
    const rec = makeRecord(hook, { plants: ["sc-1"], advances: ["sc-2"] });
    let health = computeHookHealth(chapterIndex, rec, new Map([["", "progressing"]]));
    expect(health).toMatchObject({ age: 2, dormancy: 2, stale: false, overdue: false, half_life: 2 });
    const rec2 = makeRecord(hook, { plants: ["sc-1"], advances: ["sc-3"] });
    health = computeHookHealth(chapterIndex, rec2, new Map([["", "progressing"]]));
    expect(health).toMatchObject({ age: 2, dormancy: 1, stale: false });
    const rec3 = makeRecord(hook, { plants: ["sc-1"], advances: ["sc-5"] });
    health = computeHookHealth(chapterIndex, rec3, new Map([["", "progressing"]]));
    expect(health).toMatchObject({ age: 2, dormancy: 0 });
    const hook2 = getEntity(temp.db, makeHook("快节奏", { status: "progressing", half_life: 1 }))!;
    const rec4 = makeRecord(hook2, { plants: ["sc-1"], advances: ["sc-2"] });
    health = computeHookHealth(chapterIndex, rec4, new Map([["", "progressing"]]));
    expect(health).toMatchObject({ age: 2, dormancy: 2, stale: true, overdue: false });
  });

  it("overdue 真值：埋设较早 + 当前较晚 → age > half_life*2（四章树，age=3）", () => {
    const base = seedOutlineTree();
    const vol = base.children[0];
    if (vol.type !== "volume") throw new Error("fixture 缺失 volume");
    vol.children = [
      ...(vol.children ?? []),
      {
        id: "ch-4",
        type: "chapter",
        title: "第四章",
        updated_at: T0,
        children: [
          { id: "sc-7", type: "scene", title: "场景七", updated_at: T0 },
          { id: "sc-8", type: "scene", title: "场景八", updated_at: T0 },
        ],
      },
    ];
    writeOutlineFile(temp.dir, base);
    writeProjectFile(temp.dir, {
      id: "proj-test", name: "测试书", language: "zh", schema_version: 1,
      current_position: "sc-7", created_at: T0, updated_at: T0,
    });
    const chapterIndex = buildChapterIndex(makeCtx());
    const hook = getEntity(temp.db, makeHook("积压伏笔", { status: "progressing", half_life: 1 }))!;
    const health = computeHookHealth(chapterIndex, makeRecord(hook, { plants: ["sc-1"], advances: ["sc-2"] }), new Map());
    expect(health).toMatchObject({ age: 3, overdue: true, stale: true });
  });

  it("half_life 缺省映射：payoff_timing 各档；缺失/非法 → slow_burn（25，长线保守）", () => {
    seedBase();
    const chapterIndex = buildChapterIndex(makeCtx());
    const statuses = new Map<string, string>();
    const byTiming: Record<string, number> = { immediate: 3, near_term: 8, mid_arc: 15, slow_burn: 25, endgame: 40 };
    for (const [timing, expected] of Object.entries(byTiming)) {
      const hook = getEntity(temp.db, makeHook(`节奏-${timing}`, { status: "planted", payoff_timing: timing }))!;
      const health = computeHookHealth(chapterIndex, makeRecord(hook, { plants: ["sc-1"] }), statuses);
      expect(health.half_life).toBe(expected);
    }
    const noTiming = getEntity(temp.db, makeHook("无节奏", { status: "planted" }))!;
    expect(computeHookHealth(chapterIndex, makeRecord(noTiming, { plants: ["sc-1"] }), statuses).half_life).toBe(25);
    const badTiming = getEntity(temp.db, makeHook("坏节奏", { status: "planted", payoff_timing: "weekly" }))!;
    expect(computeHookHealth(chapterIndex, makeRecord(badTiming, { plants: ["sc-1"] }), statuses).half_life).toBe(25);
    const explicit = getEntity(temp.db, makeHook("显式", { status: "planted", payoff_timing: "endgame", half_life: 5 }))!;
    expect(computeHookHealth(chapterIndex, makeRecord(explicit, { plants: ["sc-1"] }), statuses).half_life).toBe(5);
    const fractional = getEntity(temp.db, makeHook("小数半衰期", { status: "planted", payoff_timing: "immediate", half_life: 0.5 }))!;
    expect(computeHookHealth(chapterIndex, makeRecord(fractional, { plants: ["sc-1"] }), statuses).half_life).toBe(3);
  });

  it("ready_to_resolve：已设置且 current >= 节点章 → true；current < 节点章 → false；未设置 → null（不猜测）", () => {
    seedBase("sc-3");
    const chapterIndex = buildChapterIndex(makeCtx());
    const statuses = new Map<string, string>();
    const early = getEntity(temp.db, makeHook("早回收", { status: "progressing", expected_resolve_node_id: "sc-2" }))!;
    expect(computeHookHealth(chapterIndex, makeRecord(early), statuses).ready_to_resolve).toBe(true);
    const late = getEntity(temp.db, makeHook("晚回收", { status: "progressing", expected_resolve_node_id: "sc-5" }))!;
    expect(computeHookHealth(chapterIndex, makeRecord(late), statuses).ready_to_resolve).toBe(false);
    const unset = getEntity(temp.db, makeHook("未设", { status: "progressing" }))!;
    expect(computeHookHealth(chapterIndex, makeRecord(unset), statuses).ready_to_resolve).toBeNull();
    const dangling = getEntity(temp.db, makeHook("悬空", { status: "progressing", expected_resolve_node_id: "sc-999" }))!;
    expect(computeHookHealth(chapterIndex, makeRecord(dangling), statuses).ready_to_resolve).toBeNull();
    const tree = readOutlineFile(temp.dir);
    const sc4 = findOutlineNode(tree, "sc-4")!;
    sc4.deleted = true;
    sc4.deleted_at = T0;
    writeOutlineFile(temp.dir, tree);
    const softResolve = getEntity(temp.db, makeHook("软删兑现点", { status: "progressing", expected_resolve_node_id: "sc-4" }))!;
    expect(computeHookHealth(buildChapterIndex(makeCtx()), makeRecord(softResolve), statuses).ready_to_resolve).toBeNull();
  });

  it("blocked：依赖（depends_on）尚未 resolved → blocked + blocked_by；依赖已回收 → 不阻塞", () => {
    seedBase();
    const chapterIndex = buildChapterIndex(makeCtx());
    const a = makeHook("玉佩来历", { status: "progressing" });
    const b = makeHook("身世之谜", { status: "progressing" });
    const c = makeHook("已回收", { status: "resolved" });
    const statuses = new Map([
      [a, "progressing"],
      [b, "progressing"],
      [c, "resolved"],
    ]);
    const recB = getEntity(temp.db, b)!;
    const rec: HookRecord = {
      entity: recB,
      plants: [],
      advances: [],
      resolves: [],
      dependsOn: [
        { sourceType: "hook", sourceId: b, targetType: "hook", targetId: a, relationType: "depends_on" } as never,
        { sourceType: "hook", sourceId: b, targetType: "hook", targetId: c, relationType: "depends_on" } as never,
      ],
      dependedOnBy: [],
    };
    const health = computeHookHealth(chapterIndex, rec, statuses);
    expect(health.blocked).toBe(true);
    expect(health.blocked_by).toEqual([a]);
  });
});

describe("analyze_hook_health 聚合", () => {
  it("activeCount/stale/overdue/blockedChains/warnings；软删与已回收不参与", () => {
    seedBase("sc-5");
    const stale = makeHook("掉队伏笔", { status: "progressing", half_life: 1 });
    plant(stale, "sc-1");
    void stale;
    const resolved = makeHook("已回收伏笔", { status: "resolved", half_life: 1 });
    plant(resolved, "sc-1");
    const deleted = makeHook("幽灵伏笔", { status: "progressing", half_life: 1 });
    plant(deleted, "sc-1");
    softDeleteEntity(temp.db, deleted, T0);

    const overview = runAnalyzeHookHealth(makeCtx(), {});
    expect(overview.current_chapter).toBe(3);
    expect(overview.active_count).toBe(1);
    expect(overview.stale).toEqual([stale]);
    expect(overview.overdue).toEqual([]);
    expect(overview.blocked_chains).toEqual([]);
    expect(overview.warnings).toHaveLength(1);
    expect(overview.warnings[0]).toContain("掉队伏笔");
    expect(overview.warnings[0]).toContain("半衰期 1");
  });

  it("overdue 检出与 blockedChains；current_position 推进后指标变化（口径一致性）", () => {
    seedBase("sc-5");
    const a = makeHook("依赖源", { status: "progressing", half_life: 5 });
    const b = makeHook("被阻塞", { status: "progressing", half_life: 5 });
    plant(a, "sc-1");
    plant(b, "sc-1");
    depend(b, a);

    const overview = runAnalyzeHookHealth(makeCtx(), {});
    expect(overview.active_count).toBe(2);
    expect(overview.blocked_chains).toEqual([{ hookId: b, blockedBy: [a] }]);
    expect(overview.warnings.some((w) => w.includes("被阻塞") && w.includes("依赖源"))).toBe(true);
    expect(overview.overdue).toEqual([]);
  });

  it("聚合层 overdue 检出（四章树）：current 第 4 章 + 埋设第 1 章 + half_life=1 → age=3 > 2", () => {
    const base = seedOutlineTree();
    const vol = base.children[0];
    if (vol.type !== "volume") throw new Error("fixture 缺失 volume");
    vol.children = [
      ...(vol.children ?? []),
      {
        id: "ch-4",
        type: "chapter",
        title: "第四章",
        updated_at: T0,
        children: [
          { id: "sc-7", type: "scene", title: "场景七", updated_at: T0 },
          { id: "sc-8", type: "scene", title: "场景八", updated_at: T0 },
        ],
      },
    ];
    writeOutlineFile(temp.dir, base);
    writeProjectFile(temp.dir, {
      id: "proj-test", name: "测试书", language: "zh", schema_version: 1,
      current_position: "sc-7", created_at: T0, updated_at: T0,
    });
    const staleHook = makeHook("积压伏笔", { status: "progressing", half_life: 1 });
    plant(staleHook, "sc-1");
    const normal = makeHook("正常伏笔", { status: "progressing", half_life: 10 });
    plant(normal, "sc-1");
    advance(normal, "sc-7");

    const overview = runAnalyzeHookHealth(makeCtx(), {});
    expect(overview.current_chapter).toBe(4);
    expect(overview.active_count).toBe(2);
    expect(overview.stale).toEqual([staleHook]);
    expect(overview.overdue).toEqual([staleHook]);
    expect(overview.warnings).toHaveLength(2);
    const overdueWarning = overview.warnings.find((w) => w.includes("超过两倍半衰期"))!;
    expect(overdueWarning).toContain("积压伏笔");
    expect(overdueWarning).toContain("建议尽快回收");
  });
});

describe("analyze_hook_health written_unresolved（已写未回收）", () => {
  function writeChapter(chapterId: string, text: string): void {
    upsertDocument(temp.db, { ownerKind: "chapter", ownerId: chapterId, content: "[]", contentText: text, now: T0 });
  }

  it("预计回收章已写正文 → 列出（snake_case 字段 + 章号 + 章标题）", () => {
    seedBase("sc-1");
    writeChapter("ch-2", "第二章正文");
    const hookId = makeHook("断剑来历", { status: "planted", expected_resolve_node_id: "ch-2" });
    plant(hookId, "sc-1");

    const overview = runAnalyzeHookHealth(makeCtx(), {});
    expect(overview.written_unresolved).toEqual([
      {
        id: hookId,
        name: "断剑来历",
        status: "planted",
        expected_resolve_node_id: "ch-2",
        expected_resolve_chapter_number: 2,
        expected_resolve_chapter_title: "第二章",
      },
    ]);
  });

  it("预计回收章未写正文 / 已回收 → 不进清单（与 overdue 的龄期口径无关）", () => {
    seedBase("sc-5");
    writeChapter("ch-1", "第一章正文");
    const resolved = makeHook("已回收伏笔", { status: "resolved", expected_resolve_node_id: "ch-1" });
    plant(resolved, "sc-1");
    const notWritten = makeHook("未写伏笔", { status: "planted", expected_resolve_node_id: "ch-2" });
    plant(notWritten, "sc-1");

    const overview = runAnalyzeHookHealth(makeCtx(), {});
    expect(overview.written_unresolved).toEqual([]);
  });

  it("overdue（时间衰减）与 written_unresolved（写作进度）各算各的", () => {
    seedBase("sc-5");
    writeChapter("ch-2", "第二章正文");
    const hookId = makeHook("该回收了", { status: "progressing", half_life: 1, expected_resolve_node_id: "ch-2" });
    plant(hookId, "sc-1");

    const overview = runAnalyzeHookHealth(makeCtx(), {});
    expect(overview.overdue).toEqual([]);
    expect(overview.written_unresolved.map((hook) => hook.id)).toEqual([hookId]);
  });
});

describe("trace_hook_lifecycle", () => {
  it("plant（最早埋设）/advances（章节序升序）/resolve/dormancy/timelineGraph 按章节序合并", () => {
    seedBase("sc-5");
    const hookId = makeHook("身世之谜", { status: "resolved", half_life: 2 });
    plant(hookId, "sc-1");
    plant(hookId, "sc-2");
    advance(hookId, "sc-3");
    advance(hookId, "sc-1");
    resolve(hookId, "sc-5");

    const result = runTraceHookLifecycle(makeCtx(), { hook_id: hookId })!;
    expect(result.hook.id).toBe(hookId);
    expect(result.plant!.nodeId).toBe("sc-1");
    expect(result.plant!.chapter).toBe(1);
    expect(result.advances.map((e) => e.nodeId)).toEqual(["sc-1", "sc-3"]);
    expect(result.resolve!.nodeId).toBe("sc-5");
    expect(result.resolve!.nodeName).toBe("场景五");
    expect(result.dormancy).toBe(1);
    expect(result.timeline_graph.events.map((e) => `${e.kind}:${e.nodeId}`)).toEqual([
      "plant:sc-1",
      "advance:sc-1",
      "advance:sc-3",
      "resolve:sc-5",
    ]);
  });

  it("hook 不存在/已软删/非 hook 类型 → null", () => {
    seedBase();
    expect(runTraceHookLifecycle(makeCtx(), { hook_id: "hook-999" })).toBeNull();
    const charId = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    expect(runTraceHookLifecycle(makeCtx(), { hook_id: charId })).toBeNull();
    const hookId = makeHook("幽灵", { status: "planted" });
    softDeleteEntity(temp.db, hookId, T0);
    expect(runTraceHookLifecycle(makeCtx(), { hook_id: hookId })).toBeNull();
  });
});

describe("suggest_hook_payoff", () => {
  it("理想回收点（埋设章 + 半衰期）附近章 top 3；排除已回收章", () => {
    seedBase("ch-1");
    const hookId = makeHook("身世之谜", { status: "progressing", payoff_timing: "near_term" });
    plant(hookId, "ch-1");
    const result = runSuggestHookPayoff(makeCtx(), { hook_id: hookId })!;
    expect(result.suggestions).toHaveLength(3);
    expect(result.suggestions.map((s) => s.at_node)).toEqual(["ch-3", "ch-2", "ch-1"]);
    expect(result.suggestions[0].reason).toContain("半衰期 8");
    expect(result.suggestions[0].reason).toContain("理想回收点约第 9 章");

    resolve(hookId, "ch-3");
    const after = runSuggestHookPayoff(makeCtx(), { hook_id: hookId })!;
    expect(after.suggestions.map((s) => s.at_node)).toEqual(["ch-2", "ch-1"]);
    seedBase("ch-2");
    const fresh = makeHook("新伏笔", { status: "planted", payoff_timing: "near_term" });
    plant(fresh, "ch-1");
    const fromCh2 = runSuggestHookPayoff(makeCtx(), { hook_id: fresh })!;
    expect(fromCh2.suggestions.map((s) => s.at_node)).toEqual(["ch-3", "ch-2"]);
  });

  it("无埋设记录 → 空建议；hook 不存在 → null", () => {
    seedBase();
    const hookId = makeHook("未埋设", { status: "planted" });
    expect(runSuggestHookPayoff(makeCtx(), { hook_id: hookId })).toEqual({ suggestions: [] });
    expect(runSuggestHookPayoff(makeCtx(), { hook_id: "hook-999" })).toBeNull();
  });
});

describe("find_hook_opportunities", () => {
  it("R1 无伏笔埋设 → mystery；R2 多角色在场 → relationship", () => {
    seedBase();
    const c1 = createEntity(temp.db, { type: "character", name: "甲" }).id;
    const c2 = createEntity(temp.db, { type: "character", name: "乙" }).id;
    createRelation(temp.db, { sourceType: "character", sourceId: c1, targetType: "outline_node", targetId: "sc-1", relationType: "appears_in" }, temp.dir);
    createRelation(temp.db, { sourceType: "character", sourceId: c2, targetType: "outline_node", targetId: "sc-1", relationType: "appears_in" }, temp.dir);

    const result = runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })!;
    const categories = result.opportunities.map((o) => o.category);
    expect(categories).toContain("mystery");
    expect(categories).toContain("relationship");
    const rel = result.opportunities.find((o) => o.category === "relationship")!;
    expect(rel.reason).toContain("2 个角色");
  });

  it("R3 冲突外部层面 → world_building；R4 价值转向 → character_growth；已有伏笔 → R1 不触发（章级聚合场景数据）", () => {
    seedBase();
    const tree = readOutlineFile(temp.dir);
    const sc2 = findOutlineNode(tree, "sc-2")!;
    sc2.data = { conflict_levels: ["inner", "extra_personal"], value_from: "平静", value_to: "绝望" };
    writeOutlineFile(temp.dir, tree);

    const result = runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })!;
    const byCategory = new Map(result.opportunities.map((o) => [o.category, o.reason]));
    expect(byCategory.has("world_building")).toBe(true);
    expect(byCategory.get("world_building")).toContain("extra_personal");
    expect(byCategory.get("world_building")).toContain("1/2");
    expect(byCategory.get("world_building")).toContain("场景二");
    expect(byCategory.get("character_growth")).toContain("平静");
    expect(byCategory.get("character_growth")).toContain("绝望");
    expect(byCategory.get("character_growth")).toContain("1/2");
    expect(byCategory.get("character_growth")).toContain("场景二");

    const hookId = makeHook("已有伏笔", { status: "planted" });
    plant(hookId, "sc-2");
    const withPlant = runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })!;
    expect(withPlant.opportunities.map((o) => o.category)).not.toContain("mystery");
  });

  it("R3/R4 多场景命中 → 2/2 且最典型 = 子树先序第一个（场景一）", () => {
    seedBase();
    const tree = readOutlineFile(temp.dir);
    const sc1 = findOutlineNode(tree, "sc-1")!;
    sc1.data = { conflict_levels: ["extra_personal", "personal"], value_from: "希望", value_to: "绝望" };
    const sc2 = findOutlineNode(tree, "sc-2")!;
    sc2.data = { conflict_levels: ["extra_personal"], value_from: "平静", value_to: "失落" };
    writeOutlineFile(temp.dir, tree);

    const result = runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })!;
    const byCategory = new Map(result.opportunities.map((o) => [o.category, o.reason]));
    expect(byCategory.get("world_building")).toContain("2/2");
    expect(byCategory.get("world_building")).toContain("场景一");
    expect(byCategory.get("character_growth")).toContain("2/2");
    expect(byCategory.get("character_growth")).toContain("场景一");
    expect(byCategory.get("character_growth")).toContain("希望 → 绝望");
  });

  it("R3/R4 单场景章 → 1/1（计数含总数）", () => {
    seedBase();
    const tree = readOutlineFile(temp.dir);
    const ch1 = findOutlineNode(tree, "ch-1")!;
    if (ch1.type !== "chapter") throw new Error("fixture 缺失 chapter");
    ch1.children = [
      {
        id: "sc-1",
        type: "scene",
        title: "场景一",
        updated_at: T0,
        data: { conflict_levels: ["extra_personal"], value_from: "平静", value_to: "绝望" },
      },
    ];
    writeOutlineFile(temp.dir, tree);

    const result = runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })!;
    const byCategory = new Map(result.opportunities.map((o) => [o.category, o.reason]));
    expect(byCategory.get("world_building")).toContain("1/1");
    expect(byCategory.get("character_growth")).toContain("1/1");
    expect(byCategory.get("character_growth")).toContain("场景一");
  });

  it("软删场景不计入分母、不当选最典型（卡片 1.8）", () => {
    seedBase();
    const tree = readOutlineFile(temp.dir);
    const sc1 = findOutlineNode(tree, "sc-1")!;
    sc1.deleted = true;
    sc1.data = { conflict_levels: ["extra_personal"], value_from: "希望", value_to: "绝望" };
    const sc2 = findOutlineNode(tree, "sc-2")!;
    sc2.data = { conflict_levels: ["extra_personal"], value_from: "平静", value_to: "失落" };
    writeOutlineFile(temp.dir, tree);

    const result = runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })!;
    const byCategory = new Map(result.opportunities.map((o) => [o.category, o.reason]));
    expect(byCategory.get("world_building")).toBe(
      "本章 1/1 个场景冲突含外部层面（extra_personal），最典型：场景二——适合世界观类伏笔（world_building）",
    );
    expect(byCategory.get("character_growth")).toBe(
      "本章 1/1 个场景价值转向，最典型：场景二（平静 → 失落），适合角色成长类伏笔（character_growth）",
    );
  });

  it("全章场景均软删 → R3/R4 不触发（分母为空，卡片 1.8）", () => {
    seedBase();
    const tree = readOutlineFile(temp.dir);
    const sc1 = findOutlineNode(tree, "sc-1")!;
    sc1.deleted = true;
    sc1.data = { conflict_levels: ["extra_personal"], value_from: "希望", value_to: "绝望" };
    findOutlineNode(tree, "sc-2")!.deleted = true;
    writeOutlineFile(temp.dir, tree);

    const categories = runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })!.opportunities.map(
      (o) => o.category,
    );
    expect(categories).not.toContain("world_building");
    expect(categories).not.toContain("character_growth");
  });

  it("软删场景上的 plants/appears_in 不参与 R1/R2（subtreeIds 可见性口径锁，卡片 1.8）", () => {
    seedBase();
    const c1 = createEntity(temp.db, { type: "character", name: "甲" }).id;
    const c2 = createEntity(temp.db, { type: "character", name: "乙" }).id;
    createRelation(temp.db, { sourceType: "character", sourceId: c1, targetType: "outline_node", targetId: "sc-1", relationType: "appears_in" }, temp.dir);
    createRelation(temp.db, { sourceType: "character", sourceId: c2, targetType: "outline_node", targetId: "sc-1", relationType: "appears_in" }, temp.dir);
    plant(makeHook("软删场景上的伏笔", { status: "planted" }), "sc-2");

    const tree = readOutlineFile(temp.dir);
    findOutlineNode(tree, "sc-1")!.deleted = true;
    findOutlineNode(tree, "sc-2")!.deleted = true;
    writeOutlineFile(temp.dir, tree);

    const categories = runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })!.opportunities.map(
      (o) => o.category,
    );
    expect(categories).toContain("mystery");
    expect(categories).not.toContain("relationship");
  });

  it("输入非章（卷/场景）→ 抛错；章不存在/已软删 → null", () => {
    seedBase();
    expect(runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-999" })).toBeNull();
    const tree = readOutlineFile(temp.dir);
    findOutlineNode(tree, "ch-1")!.deleted = true;
    writeOutlineFile(temp.dir, tree);
    expect(runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" })).toBeNull();
    expect(() => runFindHookOpportunities(makeCtx(), { outline_node_id: "vol-1" })).toThrow(/仅支持章节点/);
    expect(() => runFindHookOpportunities(makeCtx(), { outline_node_id: "sc-1" })).toThrow(/仅支持章节点/);
  });
});

describe("detect_hook_conflicts", () => {
  it("R1 循环依赖 / R2 依赖已废弃", () => {
    seedBase();
    const a = makeHook("玉佩来历", { status: "progressing" });
    const b = makeHook("身世之谜", { status: "progressing" });
    const c = makeHook("废弃伏笔", { status: "abandoned" });
    const d = makeHook("依赖废弃者", { status: "progressing" });
    depend(a, b);
    depend(b, a);
    depend(d, c);

    const { conflicts } = runDetectHookConflicts(makeCtx(), {});
    const byField = conflicts.filter((c) => c.field === "depends_on");
    expect(byField).toHaveLength(2);
    const loop = byField.find((c) => c.description.includes("循环依赖"))!;
    expect([loop.hook_a, loop.hook_b].sort()).toEqual([a, b].sort());
    const abandoned = byField.find((c) => c.description.includes("废弃"))!;
    expect(abandoned).toMatchObject({ hook_a: d, hook_b: c });
  });

  it("R3 回收早于埋设 / R4 推进早于埋设（时间悖论）", () => {
    seedBase();
    const earlyResolve = makeHook("早回收", { status: "resolved" });
    plant(earlyResolve, "sc-3");
    resolve(earlyResolve, "sc-1");
    const earlyAdvance = makeHook("早推进", { status: "progressing" });
    plant(earlyAdvance, "sc-3");
    advance(earlyAdvance, "sc-1");

    const { conflicts } = runDetectHookConflicts(makeCtx(), {});
    const timeline = conflicts.filter((c) => c.field === "timeline");
    expect(timeline).toHaveLength(2);
    expect(timeline.some((c) => c.hook_a === earlyResolve && c.description.includes("回收节点"))).toBe(true);
    expect(timeline.some((c) => c.hook_a === earlyAdvance && c.description.includes("推进节点"))).toBe(true);
  });

  it("干净项目 → 空；软删伏笔不参与", () => {
    seedBase();
    const a = makeHook("正常", { status: "progressing" });
    const b = makeHook("被依赖", { status: "resolved" });
    depend(a, b);
    const deleted = makeHook("幽灵", { status: "progressing" });
    depend(deleted, a);
    softDeleteEntity(temp.db, deleted, T0);
    expect(runDetectHookConflicts(makeCtx(), {})).toEqual({ conflicts: [] });
  });
});

describe("hook 工具边界（data 未写回 / signal / current_position 口径）", () => {
  it("data 未被写回：全部工具调用后实体行与调用前逐字段一致（_health 不落库）", () => {
    seedBase("sc-5");
    const hookId = makeHook("身世之谜", { status: "progressing", half_life: 2, expected_resolve_node_id: "sc-4" });
    plant(hookId, "sc-1");
    advance(hookId, "sc-3");
    const before = getEntity(temp.db, hookId)!.data;

    runAnalyzeHookHealth(makeCtx(), {});
    runTraceHookLifecycle(makeCtx(), { hook_id: hookId });
    runSuggestHookPayoff(makeCtx(), { hook_id: hookId });
    runDetectHookConflicts(makeCtx(), {});
    expectDataUnchanged(hookId, before);

    const charId = createEntity(temp.db, { type: "character", name: "阿强", data: { role: "主角" } }).id;
    const charBefore = getEntity(temp.db, charId)!.data;
    runFindHookOpportunities(makeCtx(), { outline_node_id: "ch-1" });
    expectDataUnchanged(charId, charBefore);
  });

  it("节点 move 后章节序不陈旧：advances 节点移动后 dormancy 重新推导（章节不落库）", () => {
    seedBase("sc-5");
    const hookId = makeHook("身世之谜", { status: "progressing", half_life: 5 });
    plant(hookId, "sc-1");
    advance(hookId, "sc-3");

    const before = runTraceHookLifecycle(makeCtx(), { hook_id: hookId })!;
    expect(before.dormancy).toBe(1);

    const tree = readOutlineFile(temp.dir);
    const ch2 = findOutlineNode(tree, "ch-2");
    if (ch2?.type !== "chapter") throw new Error("fixture 缺失 ch-2");
    ch2.children = ch2.children!.filter((c) => c.id !== "sc-3");
    const ch3 = findOutlineNode(tree, "ch-3");
    if (ch3?.type !== "chapter") throw new Error("fixture 缺失 ch-3");
    ch3.children = [...(ch3.children ?? []), { id: "sc-3", type: "scene", title: "场景三", updated_at: T0 }];
    writeOutlineFile(temp.dir, tree);

    const after = runTraceHookLifecycle(makeCtx(), { hook_id: hookId })!;
    expect(after.dormancy).toBe(0);
  });

  it("current_position 推进：指标随写作进度变化（与 S6.4 孤儿工具同口径）", () => {
    seedBase("sc-1");
    const hookId = makeHook("身世之谜", { status: "progressing", half_life: 2 });
    plant(hookId, "sc-1");
    advance(hookId, "sc-1");

    const overview = runAnalyzeHookHealth(makeCtx(), {});
    expect(overview.current_chapter).toBe(1);
    expect(overview.stale).toEqual([]);

    writeProjectFile(temp.dir, {
      id: "proj-test", name: "测试书", language: "zh", schema_version: 1,
      current_position: "sc-5", created_at: T0, updated_at: T0,
    });
    const after = runAnalyzeHookHealth(makeCtx(), {});
    expect(after.current_chapter).toBe(3);
    expect(after.stale).toEqual([]);
    writeProjectFile(temp.dir, {
      id: "proj-test", name: "测试书", language: "zh", schema_version: 1,
      current_position: null, created_at: T0, updated_at: T0,
    });
    const fallback = runAnalyzeHookHealth(makeCtx(), {});
    expect(fallback.current_chapter).toBe(3);
  });

  it("末章软删 → 当前章基准取最后一个未软删章（不再虚报进度一章，卡片 2.7）", () => {
    seedBase(null);
    const hookId = makeHook("身世之谜", { status: "progressing", half_life: 1 });
    plant(hookId, "ch-1");
    advance(hookId, "ch-1");

    const tree = readOutlineFile(temp.dir);
    findOutlineNode(tree, "ch-3")!.deleted = true;
    findOutlineNode(tree, "sc-5")!.deleted = true;
    findOutlineNode(tree, "sc-6")!.deleted = true;
    writeOutlineFile(temp.dir, tree);

    const overview = runAnalyzeHookHealth(makeCtx(), {});
    expect(overview.current_chapter).toBe(2);
    expect(overview.stale).toEqual([]);
    const lifecycle = runTraceHookLifecycle(makeCtx(), { hook_id: hookId })!;
    expect(lifecycle.dormancy).toBe(1);
  });

  it("signal 已中止 → AbortedError（name=AbortError）", () => {
    seedBase();
    const hookId = makeHook("身世之谜", { status: "planted" });
    plant(hookId, "sc-1");
    const controller = new AbortController();
    controller.abort();
    expect(() => runAnalyzeHookHealth(makeCtx(), {}, controller.signal)).toThrowError(AbortedError);
    expect(() => runTraceHookLifecycle(makeCtx(), { hook_id: hookId }, controller.signal)).toThrowError(AbortedError);
    expect(() => runSuggestHookPayoff(makeCtx(), { hook_id: hookId }, controller.signal)).toThrowError(AbortedError);
    expect(() => runFindHookOpportunities(makeCtx(), { outline_node_id: "sc-1" }, controller.signal)).toThrowError(AbortedError);
    expect(() => runDetectHookConflicts(makeCtx(), {}, controller.signal)).toThrowError(AbortedError);
  });
});
