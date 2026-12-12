import { describe, expect, it } from "vitest";

import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { createEntity, softDeleteEntity } from "@whispering233/ai-editor-db";
import { createRelation } from "@whispering233/ai-editor-db";
import { findOutlineNode, readOutlineFile, writeOutlineFile } from "@whispering233/ai-editor-db";
import { runQueryRelationships } from "./relation.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-relation-");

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

function seedBase(): { charA: string; charB: string } {
  writeOutlineFile(temp.dir, seedOutlineTree());
  const charA = createEntity(temp.db, { type: "character", name: "阿强" }).id;
  const charB = createEntity(temp.db, { type: "character", name: "阿珍" }).id;
  createRelation(
    temp.db,
    { sourceType: "character", sourceId: charA, targetType: "character", targetId: charB, relationType: "ally" },
    temp.dir,
  );
  return { charA, charB };
}

function softDeleteNode(nodeId: string): void {
  const tree = readOutlineFile(temp.dir);
  const node = findOutlineNode(tree, nodeId);
  expect(node).toBeDefined();
  node!.deleted = true;
  node!.deleted_at = T0;
  writeOutlineFile(temp.dir, tree);
}

describe("query_relationships depth=1", () => {
  it("直接关系返回 relations（含 sourceName/targetName 联表 + metadata）", () => {
    const { charA, charB } = seedBase();
    const result = runQueryRelationships(makeCtx(), { depth: 1 });
    expect(result.relations).toHaveLength(1);
    const rel = result.relations[0];
    expect(rel.sourceId).toBe(charA);
    expect(rel.sourceName).toBe("阿强");
    expect(rel.targetId).toBe(charB);
    expect(rel.targetName).toBe("阿珍");
    expect(rel.relationType).toBe("ally");
    expect(result.paths).toBeUndefined();
  });

  it("端点过滤（source_id/target_id）与 relation_type 过滤", () => {
    const { charA, charB } = seedBase();
    createRelation(
      temp.db,
      { sourceType: "character", sourceId: charA, targetType: "outline_node", targetId: "sc-1", relationType: "appears_in" },
      temp.dir,
    );
    expect(runQueryRelationships(makeCtx(), { depth: 1, source_id: charA }).relations).toHaveLength(2);
    expect(runQueryRelationships(makeCtx(), { depth: 1, source_id: charB }).relations).toHaveLength(0);
    expect(runQueryRelationships(makeCtx(), { depth: 1, relation_type: "ally" }).relations).toHaveLength(1);
    expect(runQueryRelationships(makeCtx(), { depth: 1, relation_type: "appears_in" }).relations).toHaveLength(1);
  });

  it("实体端点软删 → 关系不可见", () => {
    const { charB } = seedBase();
    softDeleteEntity(temp.db, charB, T0);
    const result = runQueryRelationships(makeCtx(), { depth: 1 });
    expect(result.relations).toEqual([]);
  });

  it("大纲节点端点软删 → 关系不可见（端点软删联动）", () => {
    const { charA } = seedBase();
    createRelation(
      temp.db,
      { sourceType: "character", sourceId: charA, targetType: "outline_node", targetId: "sc-1", relationType: "appears_in" },
      temp.dir,
    );
    softDeleteNode("sc-1");
    const result = runQueryRelationships(makeCtx(), { depth: 1 });
    expect(result.relations.map((r) => r.relationType)).toEqual(["ally"]);
  });
});

describe("query_relationships depth=2/3", () => {
  it("depth=3 全量路径：多跳链结构（nodes/edges）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    const b = createEntity(temp.db, { type: "character", name: "阿珍" }).id;
    const c = createEntity(temp.db, { type: "character", name: "阿刚" }).id;
    createRelation(temp.db, { sourceType: "character", sourceId: a, targetType: "character", targetId: b, relationType: "ally" }, temp.dir);
    createRelation(temp.db, { sourceType: "character", sourceId: b, targetType: "character", targetId: c, relationType: "rival" }, temp.dir);

    const result = runQueryRelationships(makeCtx(), { depth: 3, source_id: a });
    expect(result.relations).toHaveLength(1);
    expect(result.paths).toBeDefined();
    const paths = result.paths!;
    expect(paths.some((p) => p.nodes.map((n) => n.id).join(">") === `${a}>${b}`)).toBe(true);
    expect(paths.some((p) => p.nodes.map((n) => n.id).join(">") === `${a}>${b}>${c}`)).toBe(true);
    const twoHop = paths.find((p) => p.nodes.length === 3)!;
    expect(twoHop.edges).toEqual([
      { from: a, to: b, relationType: "ally" },
      { from: b, to: c, relationType: "rival" },
    ]);
    expect(twoHop.nodes.map((n) => n.name)).toEqual(["阿强", "阿珍", "阿刚"]);
  });

  it("k 跳路径同样过滤软删端点（BFS 图可见性）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    const b = createEntity(temp.db, { type: "character", name: "阿珍" }).id;
    const c = createEntity(temp.db, { type: "character", name: "阿刚" }).id;
    createRelation(temp.db, { sourceType: "character", sourceId: a, targetType: "character", targetId: b, relationType: "ally" }, temp.dir);
    createRelation(temp.db, { sourceType: "character", sourceId: b, targetType: "character", targetId: c, relationType: "rival" }, temp.dir);
    softDeleteEntity(temp.db, b, T0);

    const result = runQueryRelationships(makeCtx(), { depth: 3 });
    expect(result.paths).toEqual([]);
    expect(result.relations).toEqual([]);
  });
});
