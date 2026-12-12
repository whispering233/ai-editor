import { describe, expect, it } from "vitest";

import type { DeltaChange, OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { createEntity } from "@whispering233/ai-editor-db";
import { insertDelta } from "@whispering233/ai-editor-db";
import { findOutlineNode, readOutlineFile, writeOutlineFile } from "@whispering233/ai-editor-db";
import { runComputeState, runGetDeltaHistory } from "./delta.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-delta-");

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
        ],
      },
    ],
  };
}

function makeCtx(): ToolContext {
  return { db: temp.db, outlineDir: temp.dir, projectId: "proj-test" };
}

function seedBase(initialData: Record<string, unknown> = {}): { charA: string } {
  writeOutlineFile(temp.dir, seedOutlineTree());
  const charA = createEntity(temp.db, { type: "character", name: "阿强", data: initialData }).id;
  return { charA };
}

function addDelta(nodeId: string, targetId: string, changes: DeltaChange[], description: string): void {
  insertDelta(temp.db, { nodeId, targetType: "character", targetId, changes, description });
}

function softDeleteNode(nodeId: string): void {
  const tree = readOutlineFile(temp.dir);
  const node = findOutlineNode(tree, nodeId);
  expect(node).toBeDefined();
  node!.deleted = true;
  node!.deleted_at = T0;
  writeOutlineFile(temp.dir, tree);
}

describe("compute_state", () => {
  it("透传 db 累积语义：章序前缀累积 + conflicts 标注（op=update from 不匹配跳过，不抛 409）", () => {
    const { charA } = seedBase({ power: "500" });
    const conflict = insertDelta(temp.db, {
      nodeId: "ch-1",
      targetType: "character",
      targetId: charA,
      changes: [{ field: "power", op: "update", from: "100", to: "200" }],
      description: "冲突变更",
    });
    addDelta("ch-1", charA, [{ field: "power", op: "update", from: "500", to: "600" }], "正常变更");

    const result = runComputeState(makeCtx(), {
      target_type: "character",
      target_id: charA,
      at_node_id: "sc-1",
    });
    expect(result).not.toBeNull();
    expect(result!.state).toEqual({ power: "600" });
    expect(result!.conflicts).toEqual([
      { deltaId: conflict.id, field: "power", expected: "100", actual: "500" },
    ]);
    expect(result!.targetType).toBe("character");
    expect(result!.atNodeId).toBe("sc-1");
  });

  it("目标实体不存在/已软删 → null", () => {
    const { charA } = seedBase();
    expect(
      runComputeState(makeCtx(), { target_type: "character", target_id: "char-999", at_node_id: "sc-1" }),
    ).toBeNull();
    temp.db.prepare("UPDATE entities SET deleted_at = ? WHERE id = ?").run(T0, charA);
    expect(runComputeState(makeCtx(), { target_type: "character", target_id: charA, at_node_id: "sc-1" })).toBeNull();
  });

  it("at_node 不存在 → 抛错（db 调用方 bug 约定；executor 转结构化错误喂回 LLM 自纠）", () => {
    const { charA } = seedBase();
    expect(() =>
      runComputeState(makeCtx(), { target_type: "character", target_id: charA, at_node_id: "sc-999" }),
    ).toThrow();
  });
});

describe("get_delta_history", () => {
  it("返回目标实体的全部变更记录（按全局 order 升序 = 时间序），targetName 联表填充", () => {
    const { charA } = seedBase();
    addDelta("vol-1", charA, [{ field: "power", op: "set", to: "200" }], "卷级");
    addDelta("sc-1", charA, [{ field: "power", op: "set", to: "300" }], "场景级");
    addDelta("ch-1", charA, [{ field: "power", op: "set", to: "250" }], "章级");

    const records = runGetDeltaHistory(makeCtx(), { target_type: "character", target_id: charA });
    expect(records.map((r) => r.description)).toEqual(["卷级", "场景级", "章级"]);
    for (const r of records) {
      expect(r.targetId).toBe(charA);
      expect(r.targetName).toBe("阿强");
      expect(r.changes).toBeInstanceOf(Array);
      expect(Number.isNaN(Date.parse(r.createdAt))).toBe(false);
    }
  });

  it("只返回目标实体的记录：同节点指向其他实体的 delta 不混入", () => {
    const { charA } = seedBase();
    const charB = createEntity(temp.db, { type: "character", name: "阿珍" }).id;
    addDelta("sc-1", charA, [{ field: "power", op: "set", to: "200" }], "指向阿强");
    addDelta("sc-1", charB, [{ field: "power", op: "set", to: "999" }], "指向阿珍");

    const records = runGetDeltaHistory(makeCtx(), { target_type: "character", target_id: charA });
    expect(records).toHaveLength(1);
    expect(records[0].description).toBe("指向阿强");
  });

  it("可见性三态过滤：delta 自身软删 / 触发节点软删均不可见", () => {
    const { charA } = seedBase();
    addDelta("vol-1", charA, [{ field: "power", op: "set", to: "200" }], "卷级");
    const scDelta = insertDelta(temp.db, {
      nodeId: "sc-1",
      targetType: "character",
      targetId: charA,
      changes: [{ field: "power", op: "set", to: "300" }],
      description: "场景级",
    });

    temp.db.prepare("UPDATE delta_records SET deleted_at = ? WHERE id = ?").run(T0, scDelta.id);
    let records = runGetDeltaHistory(makeCtx(), { target_type: "character", target_id: charA });
    expect(records.map((r) => r.description)).toEqual(["卷级"]);

    temp.db.prepare("UPDATE delta_records SET deleted_at = NULL WHERE id = ?").run(scDelta.id);
    softDeleteNode("sc-1");
    records = runGetDeltaHistory(makeCtx(), { target_type: "character", target_id: charA });
    expect(records.map((r) => r.description)).toEqual(["卷级"]);
  });

  it("目标实体软删 → 全部不可见；大纲节点 target 的 delta 也支持（target_type=outline_node）", () => {
    const { charA } = seedBase();
    addDelta("sc-1", charA, [{ field: "power", op: "set", to: "300" }], "场景级");
    temp.db.prepare("UPDATE entities SET deleted_at = ? WHERE id = ?").run(T0, charA);
    expect(runGetDeltaHistory(makeCtx(), { target_type: "character", target_id: charA })).toEqual([]);

    insertDelta(temp.db, {
      nodeId: "sc-1",
      targetType: "outline_node",
      targetId: "sc-2",
      changes: [{ field: "tone", op: "set", to: "暗" }],
      description: "场景基调",
    });
    const nodeRecords = runGetDeltaHistory(makeCtx(), { target_type: "outline_node", target_id: "sc-2" });
    expect(nodeRecords).toHaveLength(1);
    expect(nodeRecords[0].targetName).toBe("场景二");
    softDeleteNode("sc-2");
    expect(runGetDeltaHistory(makeCtx(), { target_type: "outline_node", target_id: "sc-2" })).toEqual([]);
  });

  it("无记录 → 空数组", () => {
    const { charA } = seedBase();
    expect(runGetDeltaHistory(makeCtx(), { target_type: "character", target_id: charA })).toEqual([]);
    expect(runGetDeltaHistory(makeCtx(), { target_type: "character", target_id: "char-999" })).toEqual([]);
  });
});
