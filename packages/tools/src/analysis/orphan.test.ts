import { describe, expect, it } from "vitest";

import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { createEntity, softDeleteEntity } from "@whispering233/ai-editor-db";
import { createRelation, insertDelta } from "@whispering233/ai-editor-db";
import { findOutlineNode, readOutlineFile, writeOutlineFile, writeProjectFile } from "@whispering233/ai-editor-db";
import { runFindOrphanElements } from "./orphan.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-orphan-");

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
        ],
      },
    ],
  };
}

function makeCtx(): ToolContext {
  return { db: temp.db, outlineDir: temp.dir, projectId: "proj-test" };
}

function appearsIn(characterId: string, nodeId: string): void {
  createRelation(
    temp.db,
    { sourceType: "character", sourceId: characterId, targetType: "outline_node", targetId: nodeId, relationType: "appears_in" },
    temp.dir,
  );
}

function insertRelationRaw(
  input: { sourceType: string; sourceId: string; targetType: string; targetId: string; relationType: string },
): { id: string } {
  const id = `rel-test-${Math.random().toString(36).slice(2, 8)}`;
  temp.db.prepare(
    `INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, metadata, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  ).run(id, input.sourceType, input.sourceId, input.targetType, input.targetId, input.relationType, T0, T0);
  return { id };
}

function softDeleteNode(nodeId: string): void {
  const tree = readOutlineFile(temp.dir);
  const node = findOutlineNode(tree, nodeId)!;
  node.deleted = true;
  node.deleted_at = T0;
  writeOutlineFile(temp.dir, tree);
}

function purgeNode(nodeId: string): void {
  const tree = readOutlineFile(temp.dir);
  const ch1 = findOutlineNode(tree, "ch-1")!;
  if (ch1.type !== "chapter") throw new Error("fixture 缺失 ch-1");
  ch1.children = ch1.children!.filter((c) => c.id !== nodeId);
  writeOutlineFile(temp.dir, tree);
}

describe("find_orphan_elements unused_characters", () => {
  it("从未出场 / 最后活跃章早于最新章 → 检出；当前章活跃与软删角色不列", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    createEntity(temp.db, { type: "character", name: "隐形人" });
    const stale = createEntity(temp.db, { type: "character", name: "掉线者" }).id;
    const active = createEntity(temp.db, { type: "character", name: "活跃者" }).id;
    const viaDelta = createEntity(temp.db, { type: "character", name: "变更活跃" }).id;
    const deleted = createEntity(temp.db, { type: "character", name: "幽灵角色" }).id;

    appearsIn(stale, "sc-1");
    appearsIn(active, "sc-3");
    insertDelta(temp.db, { nodeId: "sc-4", targetType: "character", targetId: viaDelta, changes: [{ field: "power", op: "set", to: "1" }], description: "第2章变更" });
    softDeleteEntity(temp.db, deleted, T0);

    const { unused_characters } = runFindOrphanElements(makeCtx(), {});
    const byName = new Map(unused_characters.map((u) => [u.name, u]));
    expect(byName.get("隐形人")).toMatchObject({ lastActiveChapter: null });
    expect(byName.get("隐形人")!.description).toContain("从未出场");
    expect(byName.get("掉线者")).toMatchObject({ lastActiveChapter: 1 });
    expect(byName.get("掉线者")!.description).toContain("第 1 章");
    expect(byName.get("掉线者")!.description).toContain("第 2 章");
    expect(byName.has("活跃者")).toBe(false);
    expect(byName.has("变更活跃")).toBe(false);
    expect(byName.has("幽灵角色")).toBe(false);
  });

  it("超过实体列表上限（200）的角色仍被扫描", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    for (let i = 0; i < 201; i += 1) {
      createEntity(temp.db, { type: "character", name: `角色${String(i).padStart(3, "0")}` });
    }

    const { unused_characters } = runFindOrphanElements(makeCtx(), {});
    expect(unused_characters).toHaveLength(201);
  });

  it("「当前最新章」口径 = current_position：规划未写章节的活跃角色不误报", () => {
    writeOutlineFile(temp.dir, {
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
              children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: T0 }],
            },
            {
              id: "ch-2",
              type: "chapter",
              title: "第二章",
              updated_at: T0,
              children: [{ id: "sc-2", type: "scene", title: "场景二", updated_at: T0 }],
            },
            {
              id: "ch-3",
              type: "chapter",
              title: "第三章",
              updated_at: T0,
              children: [{ id: "sc-3", type: "scene", title: "场景三", updated_at: T0 }],
            },
          ],
        },
      ],
    });
    writeProjectFile(temp.dir, {
      id: "proj-test",
      name: "测试书",
      language: "zh",
        schema_version: 1,
      current_position: "sc-1",
      created_at: T0,
      updated_at: T0,
    });
    const future = createEntity(temp.db, { type: "character", name: "预写角色" }).id;
    const current = createEntity(temp.db, { type: "character", name: "当前角色" }).id;
    appearsIn(future, "sc-2");
    appearsIn(current, "sc-1");

    const result = runFindOrphanElements(makeCtx(), {});
    const byName = new Map(result.unused_characters.map((u) => [u.name, u]));
    expect(byName.has("预写角色")).toBe(false);
    expect(byName.has("当前角色")).toBe(false);

    writeProjectFile(temp.dir, {
      id: "proj-test",
      name: "测试书",
      language: "zh",
        schema_version: 1,
      current_position: "sc-3",
      created_at: T0,
      updated_at: T0,
    });
    const advanced = runFindOrphanElements(makeCtx(), {});
    const byName2 = new Map(advanced.unused_characters.map((u) => [u.name, u]));
    expect(byName2.get("预写角色")).toMatchObject({ lastActiveChapter: 2 });
    expect(byName2.get("预写角色")!.description).toContain("当前最新第 3 章");
    expect(byName2.get("当前角色")).toMatchObject({ lastActiveChapter: 1 });
  });
});

describe("find_orphan_elements 悬空与不一致", () => {
  it("unresolved_deltas：目标端点软删/缺失的 delta；trigger_missing 也列入", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const target = createEntity(temp.db, { type: "character", name: "目标" }).id;
    insertDelta(temp.db, { nodeId: "sc-2", targetType: "character", targetId: target, changes: [{ field: "a", op: "set", to: "1" }], description: "目标将软删" });
    insertDelta(temp.db, { nodeId: "sc-2", targetType: "character", targetId: "char-ghost", changes: [{ field: "b", op: "set", to: "2" }], description: "目标已缺失" });
    insertDelta(temp.db, { nodeId: "sc-1", targetType: "character", targetId: target, changes: [{ field: "c", op: "set", to: "3" }], description: "触发节点已缺失" });

    temp.db.prepare("UPDATE entities SET deleted_at = ? WHERE id = ?").run(T0, target);
    purgeNode("sc-1");

    const { unresolved_deltas } = runFindOrphanElements(makeCtx(), {});
    const byDesc = new Map(unresolved_deltas.map((d) => [d.description, d]));
    expect(byDesc.get("目标将软删")).toMatchObject({ reason: "target_deleted" });
    expect(byDesc.get("目标已缺失")).toMatchObject({ reason: "target_missing" });
    expect(byDesc.get("触发节点已缺失")).toMatchObject({ reason: "trigger_missing" });
    expect(unresolved_deltas).toHaveLength(3);
  });

  it("dangling_relations：端点物理删除的关系（purge 残留）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    const rel = insertRelationRaw({ sourceType: "character", sourceId: a, targetType: "outline_node", targetId: "sc-gone", relationType: "appears_in" });
    insertRelationRaw({ sourceType: "character", sourceId: a, targetType: "outline_node", targetId: "sc-1", relationType: "appears_in" });

    const { dangling_relations, inconsistent_soft_deletes } = runFindOrphanElements(makeCtx(), {});
    expect(dangling_relations).toHaveLength(1);
    expect(dangling_relations[0]).toMatchObject({ id: rel.id, relationType: "appears_in", reason: "target_missing" });
    expect(inconsistent_soft_deletes).toEqual([]);
  });

  it("inconsistent_soft_deletes：大纲节点软删但 relation/delta 未级联（幽灵形态，诊断）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    insertRelationRaw({ sourceType: "character", sourceId: a, targetType: "outline_node", targetId: "sc-2", relationType: "appears_in" });
    insertDelta(temp.db, { nodeId: "sc-2", targetType: "character", targetId: a, changes: [{ field: "a", op: "set", to: "1" }], description: "软删节点的变更" });
    softDeleteNode("sc-2");

    const { inconsistent_soft_deletes } = runFindOrphanElements(makeCtx(), {});
    expect(inconsistent_soft_deletes).toHaveLength(2);
    const kinds = inconsistent_soft_deletes.map((i) => i.kind).sort();
    expect(kinds).toEqual(["delta", "relation"]);
    const relEntry = inconsistent_soft_deletes.find((i) => i.kind === "relation")!;
    expect(relEntry.endpointId).toBe("sc-2");
    expect(relEntry.description).toContain("appears_in");
    const deltaEntry = inconsistent_soft_deletes.find((i) => i.kind === "delta")!;
    expect(deltaEntry.nodeId).toBe("sc-2");
    expect(deltaEntry.description).toContain("软删节点的变更");
  });

  it("干净项目 → 四维全空；signal 已中止 → 抛错", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    appearsIn(a, "sc-3");
    const result = runFindOrphanElements(makeCtx(), {});
    expect(result.unused_characters).toEqual([]);
    expect(result.unresolved_deltas).toEqual([]);
    expect(result.dangling_relations).toEqual([]);
    expect(result.inconsistent_soft_deletes).toEqual([]);

    const controller = new AbortController();
    controller.abort();
    expect(() => runFindOrphanElements(makeCtx(), {}, controller.signal)).toThrow(/中止/);
  });
});
