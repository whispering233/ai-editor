import { describe, expect, it } from "vitest";
import { createEntity, createRelation, writeOutlineFile } from "@whispering233/ai-editor-db";
import { runQueryRelationships } from "./relation.js";
import { tempToolFixture, seedOutlineTree } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-relation-");

const T0 = "2026-08-01T10:00:00Z";

function seedBase(): { charA: string; charB: string } {
  writeOutlineFile(temp.dir, seedOutlineTree(T0));
  const charA = createEntity(temp.db, { type: "character", name: "阿强" }).id;
  const charB = createEntity(temp.db, { type: "character", name: "阿珍" }).id;
  createRelation(
    temp.db,
    { sourceType: "character", sourceId: charA, targetType: "character", targetId: charB, relationType: "ally" },
    temp.dir,
  );
  return { charA, charB };
}

describe("query_relationships", () => {
  it("depth=1 返回关系联表字段并透传端点/类型过滤", () => {
    const { charA, charB } = seedBase();
    createRelation(
      temp.db,
      { sourceType: "character", sourceId: charA, targetType: "outline_node", targetId: "sc-1", relationType: "appears_in" },
      temp.dir,
    );

    const result = runQueryRelationships(temp.ctx, { depth: 1 });
    expect(result.relations).toHaveLength(2);
    expect(result.relations[0]).toMatchObject({
      sourceId: charA,
      sourceName: "阿强",
      targetId: charB,
      targetName: "阿珍",
      relationType: "ally",
    });
    expect(result.paths).toBeUndefined();
    expect(runQueryRelationships(temp.ctx, { depth: 1, source_id: charA }).relations).toHaveLength(2);
    expect(runQueryRelationships(temp.ctx, { depth: 1, source_id: charB }).relations).toHaveLength(0);
    expect(runQueryRelationships(temp.ctx, { depth: 1, relation_type: "ally" }).relations).toHaveLength(1);
    expect(runQueryRelationships(temp.ctx, { depth: 1, relation_type: "appears_in" }).relations).toHaveLength(1);
  });

  it("depth=3 返回多跳路径结构（nodes/edges）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree(T0));
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    const b = createEntity(temp.db, { type: "character", name: "阿珍" }).id;
    const c = createEntity(temp.db, { type: "character", name: "阿刚" }).id;
    createRelation(temp.db, { sourceType: "character", sourceId: a, targetType: "character", targetId: b, relationType: "ally" }, temp.dir);
    createRelation(temp.db, { sourceType: "character", sourceId: b, targetType: "character", targetId: c, relationType: "rival" }, temp.dir);

    const result = runQueryRelationships(temp.ctx, { depth: 3, source_id: a });
    expect(result.relations).toHaveLength(1);
    const twoHop = result.paths!.find((p) => p.nodes.length === 3)!;
    expect(twoHop.nodes.map((n) => n.name)).toEqual(["阿强", "阿珍", "阿刚"]);
    expect(twoHop.edges).toEqual([
      { from: a, to: b, relationType: "ally" },
      { from: b, to: c, relationType: "rival" },
    ]);
  });
});
