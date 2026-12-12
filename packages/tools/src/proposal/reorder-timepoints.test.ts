import { describe, expect, it } from "vitest";

import type { ToolContext } from "../context.js";
import { listTimepoints, softDeleteEntity } from "@whispering233/ai-editor-db";
import { AbortedError } from "../analysis/utils.js";
import { buildProposeReorderTimepoints, runProposeReorderTimepoints } from "./reorder-timepoints.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-prop-reorder-tp-");

const T0 = "2026-08-01T00:00:00Z";

function seedTimepoints(names: string[]): string[] {
  const ids: string[] = [];
  names.forEach((name, i) => {
    const id = `tp-prop-reorder-${i}`;
    ids.push(id);
    temp.db.prepare(
      `INSERT INTO entities (id, type, name, sort_order, created_at, updated_at)
       VALUES (?, 'timepoint', ?, ?, ?, ?)`,
    ).run(id, name, i, T0, T0);
  });
  return ids;
}

function makeCtx(): ToolContext {
  return { db: temp.db, outlineDir: temp.dir, projectId: "proj-test" };
}

describe("propose_reorder_timepoints build", () => {
  it("完整提案结构：type/args/references 全量快照（每时间点自身 updated_at）/summary/preview.changes", () => {
    const ids = seedTimepoints(["少年时", "玉佩来历揭开", "第二次交手", "大婚之夜"]);
    const newOrder = [ids[0], ids[2], ids[1], ids[3]];
    const proposal = buildProposeReorderTimepoints(makeCtx(), { timepoint_ids: newOrder });
    expect(proposal.type).toBe("propose_reorder_timepoints");
    expect(proposal.args).toEqual({ timepoint_ids: newOrder });
    expect(proposal.project_id).toBe("proj-test");
    expect(proposal.references).toHaveLength(4);
    expect(proposal.references.map((r) => r.id)).toEqual(newOrder);
    for (const r of proposal.references) {
      expect(r).toEqual({ kind: "entity", id: r.id, updated_at: T0 });
    }
    expect(proposal.summary).toBe("按时间标签语义排序 4 个时间点");
    expect(proposal.preview).toEqual({
      changes: [
        "「第二次交手」从第 3 位移到第 2 位",
        "「玉佩来历揭开」从第 2 位移到第 3 位",
      ],
    });
  });

  it("preview changes 仅列变化时间点；name 缺失用 id", () => {
    const ids = seedTimepoints(["拂晓", "正午", "黄昏"]);
    const newOrder = [ids[0], ids[2], ids[1]];
    const proposal = buildProposeReorderTimepoints(makeCtx(), { timepoint_ids: newOrder });
    expect(proposal.preview).toEqual({
      changes: ["「黄昏」从第 3 位移到第 2 位", "「正午」从第 2 位移到第 3 位"],
    });
    temp.db.prepare("UPDATE entities SET name = '' WHERE id = ?").run(ids[2]);
    const emptyName = buildProposeReorderTimepoints(makeCtx(), { timepoint_ids: [ids[2], ids[0], ids[1]] });
    expect(emptyName.preview).toEqual({
      changes: [
        `「${ids[2]}」从第 3 位移到第 1 位`,
        "「拂晓」从第 1 位移到第 2 位",
        "「正午」从第 2 位移到第 3 位",
      ],
    });
  });

  it("集合与当前时间轴不一致 → 抛错（缺/多/重复，LLM 幻觉漏时间点喂回自纠）", () => {
    const ids = seedTimepoints(["拂晓", "正午", "黄昏"]);
    expect(() => buildProposeReorderTimepoints(makeCtx(), { timepoint_ids: [ids[2], ids[0]] })).toThrow(
      /时间点集合与当前时间轴不一致.*缺失 1 个/,
    );
    expect(() => buildProposeReorderTimepoints(makeCtx(), { timepoint_ids: [ids[2], ids[1], ids[0], "tp-999"] })).toThrow(
      /时间点集合与当前时间轴不一致.*多余 1 个/,
    );
    expect(() => buildProposeReorderTimepoints(makeCtx(), { timepoint_ids: [ids[0], ids[1], ids[0]] })).toThrow(
      /时间点集合与当前时间轴不一致.*含重复/,
    );
  });

  it("软删时间点不参与集合：新序必须剔除软删时间点，否则抛错", () => {
    const ids = seedTimepoints(["拂晓", "正午", "黄昏"]);
    softDeleteEntity(temp.db, ids[1], T0);
    expect(() => buildProposeReorderTimepoints(makeCtx(), { timepoint_ids: [ids[1], ids[0], ids[2]] })).toThrow(
      /时间点集合与当前时间轴不一致/,
    );
    const proposal = buildProposeReorderTimepoints(makeCtx(), { timepoint_ids: [ids[2], ids[0]] });
    expect(proposal.references.map((r) => r.id)).toEqual([ids[2], ids[0]]);
    expect(proposal.summary).toBe("按时间标签语义排序 2 个时间点");
  });
});

describe("propose_reorder_timepoints run", () => {
  it("tool_result 仅 { proposal_id, summary }：prop_ 前缀 + 一句话摘要，无预览细节", () => {
    const ids = seedTimepoints(["拂晓", "正午"]);
    const result = runProposeReorderTimepoints(makeCtx(), { timepoint_ids: [ids[1], ids[0]] });
    expect(Object.keys(result).sort()).toEqual(["proposal_id", "summary"]);
    expect(result.proposal_id.startsWith("prop_")).toBe(true);
    expect(result.summary).toBe("按时间标签语义排序 2 个时间点");
  });

  it("不落盘：调用后时间点序零变化（与 S6.7 reorder_timepoints 对比的核心差异）", () => {
    const ids = seedTimepoints(["拂晓", "正午", "黄昏"]);
    runProposeReorderTimepoints(makeCtx(), { timepoint_ids: [ids[2], ids[0], ids[1]] });
    expect(listTimepoints(temp.db).map((r) => r.id)).toEqual(ids);
    const raw = temp.db.prepare("SELECT updated_at FROM entities WHERE type = 'timepoint' ORDER BY id").all() as Array<{
      updated_at: string;
    }>;
    expect(raw.every((r) => r.updated_at === T0)).toBe(true);
  });
});

describe("signal aborted", () => {
  it("signal 已中止时抛 AbortedError", () => {
    const controller = new AbortController();
    controller.abort();
    const ctx = makeCtx();
    expect(() => runProposeReorderTimepoints(ctx, { timepoint_ids: ["tp-x"] }, controller.signal)).toThrow(AbortedError);
  });
});
