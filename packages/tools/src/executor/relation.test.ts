import { describe, expect, it } from "vitest";
import { createEntity, getRelation } from "@whispering233/ai-editor-db";
import { writeOutlineFile } from "@whispering233/ai-editor-db";
import { buildProposal } from "../proposal/types.js";
import { executeAddRelation, executeRemoveRelation } from "./relation.js";
import { tempToolFixture, seedOutlineTreeSingleScene } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-exec-relation-");

const T0 = "2026-08-01T10:00:00Z";

function makeProposal(type: string, args: Record<string, unknown>): ReturnType<typeof buildProposal> {
  return buildProposal(temp.ctx, type, args, [], `测试摘要 ${type}`);
}

describe("add_relation", () => {
  it("写路径：端点类型透传（已派生 source_type/target_type），返回新 id（rel- 前缀）", () => {
    const a = createEntity(temp.db, { type: "character", name: "甲" });
    const b = createEntity(temp.db, { type: "character", name: "乙" });
    const result = executeAddRelation(
      temp.ctx,
      makeProposal("propose_add_relation", {
        source_type: "character",
        source_id: a.id,
        target_type: "character",
        target_id: b.id,
        relation_type: "ally",
      }),
    );
    expect(result.id).toMatch(/^rel-/);
    const rel = getRelation(temp.db, result.id as string, temp.dir)!;
    expect(rel).toMatchObject({ source_type: "character", source_id: a.id, relation_type: "ally", target_id: b.id });
  });

  it("大纲节点端点 + metadata 透传", () => {
    writeOutlineFile(temp.dir, seedOutlineTreeSingleScene(T0));
    const a = createEntity(temp.db, { type: "character", name: "甲" });
    const result = executeAddRelation(
      temp.ctx,
      makeProposal("propose_add_relation", {
        source_type: "character",
        source_id: a.id,
        target_type: "outline_node",
        target_id: "sc-1",
        relation_type: "appears_in",
        metadata: { chapter: 1 },
      }),
    );
    expect(getRelation(temp.db, result.id as string, temp.dir)!.metadata).toEqual({ chapter: 1 });
  });

  it("伏笔关系源端仅章：executor 直写 db 也拦——非章节点/实体源端均拒", () => {
    writeOutlineFile(temp.dir, seedOutlineTreeSingleScene(T0));
    const hook = createEntity(temp.db, { type: "hook", name: "身世之谜" });
    const char = createEntity(temp.db, { type: "character", name: "阿强" });
    const ok = executeAddRelation(
      temp.ctx,
      makeProposal("propose_add_relation", {
        source_type: "outline_node",
        source_id: "ch-1",
        target_type: "hook",
        target_id: hook.id,
        relation_type: "plants",
      }),
    );
    expect(ok.id).toMatch(/^rel-/);
    expect(() =>
      executeAddRelation(
        temp.ctx,
        makeProposal("propose_add_relation", {
          source_type: "outline_node",
          source_id: "sc-1",
          target_type: "hook",
          target_id: hook.id,
          relation_type: "advances",
        }),
      ),
    ).toThrow(/伏笔锚点须为章/);
    expect(() =>
      executeAddRelation(
        temp.ctx,
        makeProposal("propose_add_relation", {
          source_type: "character",
          source_id: char.id,
          target_type: "outline_node",
          target_id: "sc-1",
          relation_type: "resolves",
        }),
      ),
    ).toThrow(/源端须为章大纲节点/);
  });

});

describe("remove_relation", () => {
  it("写路径：物理删除（——行真删、不置 deleted_at、不进回收站）", () => {
    const a = createEntity(temp.db, { type: "character", name: "甲" });
    const b = createEntity(temp.db, { type: "character", name: "乙" });
    const rel = executeAddRelation(
      temp.ctx,
      makeProposal("propose_add_relation", {
        source_type: "character",
        source_id: a.id,
        target_type: "character",
        target_id: b.id,
        relation_type: "ally",
      }),
    );
    const result = executeRemoveRelation(temp.ctx, makeProposal("propose_remove_relation", { relation_id: rel.id }));
    expect(result).toEqual({ id: rel.id, deleted: true });
    expect(getRelation(temp.db, rel.id as string, temp.dir)).toBeNull();
    expect(temp.db.prepare("SELECT id FROM relation_records WHERE id = ?").get(rel.id)).toBeUndefined();
  });

  it("关系不存在 → 抛错（fail-fast）", () => {
    expect(() => executeRemoveRelation(temp.ctx, makeProposal("propose_remove_relation", { relation_id: "rel-999" }))).toThrow(/关系不存在/);
  });
});
