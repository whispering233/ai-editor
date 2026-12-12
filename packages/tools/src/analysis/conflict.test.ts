import { describe, expect, it } from "vitest";

import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { createEntity, softDeleteEntity } from "@whispering233/ai-editor-db";
import { createRelation } from "@whispering233/ai-editor-db";
import { writeOutlineFile } from "@whispering233/ai-editor-db";
import { runDetectConflicts } from "./conflict.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-conflict-");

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
            children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: T0 }],
          },
        ],
      },
    ],
  };
}

function makeCtx(): ToolContext {
  return { db: temp.db, outlineDir: temp.dir, projectId: "proj-test" };
}

function seedBase(): { a: string; b: string; c: string; d: string } {
  writeOutlineFile(temp.dir, seedOutlineTree());
  const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
  const b = createEntity(temp.db, { type: "character", name: "阿珍" }).id;
  const c = createEntity(temp.db, { type: "character", name: "阿刚" }).id;
  const d = createEntity(temp.db, { type: "character", name: "阿灭" }).id;
  return { a, b, c, d };
}

const rel = (source: string, target: string, relationType: string): void => {
  createRelation(temp.db, { sourceType: "character", sourceId: source, targetType: "character", targetId: target, relationType }, temp.dir);
};

describe("detect_conflicts 规则检出", () => {
  it("R1 对称关系单向缺失（ally/family）→ error；双向对称无检出", () => {
    const { a, b, c, d } = seedBase();
    rel(a, b, "ally");
    rel(c, d, "family");
    rel(d, c, "family");

    const { conflicts } = runDetectConflicts(makeCtx(), {});
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      entity_a: a,
      entity_b: b,
      field: "relations",
      rule: "symmetric_missing",
      severity: "error",
    });
    expect(conflicts[0].description).toContain("单向 ally");
  });

  it("R1 覆盖 rival（卡 8.1 起对称）→ 单向 rival 报矛盾；双向 rival 无检出", () => {
    const { a, b, c, d } = seedBase();
    rel(a, b, "rival");
    rel(c, d, "rival");
    rel(d, c, "rival");

    const { conflicts } = runDetectConflicts(makeCtx(), {});
    expect(conflicts).toHaveLength(1);
    expect(new Set([conflicts[0].entity_a, conflicts[0].entity_b])).toEqual(new Set([a, b]));
    expect(conflicts[0].description).toContain("单向 rival");
  });

  it("R2 互斥关系并存（ally + rival）→ warning（两类均双向时 R1 不触发，只报互斥）", () => {
    const { a, b } = seedBase();
    rel(a, b, "ally");
    rel(b, a, "ally");
    rel(b, a, "rival");
    rel(a, b, "rival");

    const { conflicts } = runDetectConflicts(makeCtx(), {});
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      field: "relations",
      rule: "mutually_exclusive",
      severity: "warning",
    });
    expect(conflicts[0].description).toContain("互斥");
    expect(conflicts[0].description).toContain("ally");
    expect(conflicts[0].description).toContain("rival");
  });

  it("R3 互相击杀（双向 kills）→ error；单向 kills 正常", () => {
    const { a, b, c, d } = seedBase();
    rel(a, b, "kills");
    rel(b, a, "kills");
    rel(c, d, "kills");

    const { conflicts } = runDetectConflicts(makeCtx(), {});
    expect(conflicts).toHaveLength(1);
    expect(new Set([conflicts[0].entity_a, conflicts[0].entity_b])).toEqual(new Set([a, b]));
    expect(conflicts[0]).toMatchObject({ rule: "mutual_kill", severity: "error" });
    expect(conflicts[0].description).toContain("互相击杀");
  });
});

describe("detect_conflicts 过滤与边界", () => {
  it("types 过滤：只检测指定实体类型（hook 实体间关系不参与 character 检测）", () => {
    const { a, b } = seedBase();
    rel(a, b, "ally");
    const h1 = createEntity(temp.db, { type: "hook", name: "伏笔一" }).id;
    const h2 = createEntity(temp.db, { type: "hook", name: "伏笔二" }).id;
    createRelation(temp.db, { sourceType: "hook", sourceId: h1, targetType: "hook", targetId: h2, relationType: "ally" }, temp.dir);

    const hooks = runDetectConflicts(makeCtx(), { types: ["hook"] });
    expect(hooks.conflicts).toHaveLength(1);
    expect(new Set([hooks.conflicts[0].entity_a, hooks.conflicts[0].entity_b])).toEqual(new Set([h1, h2]));
    const chars = runDetectConflicts(makeCtx(), { types: ["character"] });
    expect(chars.conflicts).toHaveLength(1);
    expect(chars.conflicts[0].entity_a).toBe(a);
  });

  it("relation_filter 过滤：集合外的关系类型不参与任何规则", () => {
    const { a, b } = seedBase();
    rel(a, b, "ally");
    rel(b, a, "kills");
    rel(a, b, "kills");

    const killsOnly = runDetectConflicts(makeCtx(), { relation_filter: ["kills"] });
    expect(killsOnly.conflicts).toHaveLength(1);
    expect(killsOnly.conflicts[0].description).toContain("互相击杀");
    const allyOnly = runDetectConflicts(makeCtx(), { relation_filter: ["ally"] });
    expect(allyOnly.conflicts).toHaveLength(1);
    expect(allyOnly.conflicts[0].description).toContain("单向 ally");
  });

  it("软删实体不可见：其关系不参与检测", () => {
    const { a, b } = seedBase();
    rel(a, b, "ally");
    softDeleteEntity(temp.db, b, T0);
    const { conflicts } = runDetectConflicts(makeCtx(), {});
    expect(conflicts).toEqual([]);
  });

  it("无矛盾 → 空数组；signal 已中止 → 抛错", () => {
    const { a, b } = seedBase();
    rel(a, b, "ally");
    rel(b, a, "ally");
    expect(runDetectConflicts(makeCtx(), {})).toEqual({ conflicts: [] });

    const controller = new AbortController();
    controller.abort();
    expect(() => runDetectConflicts(makeCtx(), {}, controller.signal)).toThrow(/中止/);
  });
});
