import { describe, expect, it } from "vitest";
import type { DeltaChange } from "@whispering233/ai-editor-shared";
import { createEntity, insertDelta, writeOutlineFile } from "@whispering233/ai-editor-db";
import { runComputeState, runGetDeltaHistory } from "./delta.js";
import { tempToolFixture, seedOutlineTree } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-delta-");

const T0 = "2026-08-01T10:00:00Z";

function seedBase(initialData: Record<string, unknown> = {}): { charA: string } {
  writeOutlineFile(temp.dir, seedOutlineTree(T0));
  const charA = createEntity(temp.db, { type: "character", name: "阿强", data: initialData }).id;
  return { charA };
}

function addDelta(nodeId: string, targetId: string, changes: DeltaChange[], description: string): void {
  insertDelta(temp.db, { nodeId, targetType: "character", targetId, changes, description });
}

describe("compute_state", () => {
  it("at_node/target 参数映射并透传 db 返回形状", () => {
    const { charA } = seedBase();
    addDelta("ch-1", charA, [{ field: "power", op: "set", to: "600" }], "正常变更");

    const result = runComputeState(temp.ctx, {
      target_type: "character",
      target_id: charA,
      at_node_id: "sc-1",
    });
    expect(result).toMatchObject({
      state: { power: "600" },
      conflicts: [],
      targetType: "character",
      atNodeId: "sc-1",
    });
  });

  it("at_node 不存在 → 抛错", () => {
    const { charA } = seedBase();
    expect(() =>
      runComputeState(temp.ctx, { target_type: "character", target_id: charA, at_node_id: "sc-999" }),
    ).toThrow();
  });
});

describe("get_delta_history", () => {
  it("按时间序返回目标实体记录并填充 targetName", () => {
    const { charA } = seedBase();
    addDelta("vol-1", charA, [{ field: "power", op: "set", to: "200" }], "卷级");
    addDelta("sc-1", charA, [{ field: "power", op: "set", to: "300" }], "场景级");
    addDelta("ch-1", charA, [{ field: "power", op: "set", to: "250" }], "章级");

    const records = runGetDeltaHistory(temp.ctx, { target_type: "character", target_id: charA });
    expect(records.map((r) => r.description)).toEqual(["卷级", "场景级", "章级"]);
    expect(records.every((r) => r.targetId === charA && r.targetName === "阿强")).toBe(true);
    expect(records.every((r) => Array.isArray(r.changes) && !Number.isNaN(Date.parse(r.createdAt)))).toBe(true);
  });
});
