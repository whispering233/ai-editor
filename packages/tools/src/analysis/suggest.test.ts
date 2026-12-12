import { describe, expect, it } from "vitest";

import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { createEntity, softDeleteEntity } from "@whispering233/ai-editor-db";
import { createRelation } from "@whispering233/ai-editor-db";
import { writeOutlineFile } from "@whispering233/ai-editor-db";
import { runSuggestConnections } from "./suggest.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-suggest-");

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

function appearsIn(characterId: string, nodeId: string): void {
  createRelation(
    temp.db,
    { sourceType: "character", sourceId: characterId, targetType: "outline_node", targetId: nodeId, relationType: "appears_in" },
    temp.dir,
  );
}

function link(a: string, b: string, relationType: string): void {
  createRelation(temp.db, { sourceType: "character", sourceId: a, targetType: "character", targetId: b, relationType }, temp.dir);
}

describe("suggest_connections 信号", () => {
  it("S1 共享场景（同场戏）→ 建议 ally（含场景名与次数）；无共享场景的候选不列", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    const b = createEntity(temp.db, { type: "character", name: "阿珍" }).id;
    const c = createEntity(temp.db, { type: "character", name: "阿刚" }).id;

    appearsIn(a, "sc-1");
    appearsIn(a, "sc-2");
    appearsIn(b, "sc-1");
    appearsIn(b, "sc-2");
    appearsIn(c, "sc-2");

    const { suggestions } = runSuggestConnections(makeCtx(), { entity_id: a })!;
    expect(suggestions).toHaveLength(2);
    const byTarget = new Map(suggestions.map((s) => [s.target_id, s]));
    expect(byTarget.get(b)).toMatchObject({ relation_type: "ally" });
    expect(byTarget.get(b)!.reason).toContain("2 个场景");
    expect(byTarget.get(b)!.reason).toContain("场景一");
    expect(byTarget.get(c)!.reason).toContain("1 个场景");
  });

  it("S2 共同邻居（朋友的朋友）→ 建议 ally；信号强度排序（场景 > 邻居）", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    const x = createEntity(temp.db, { type: "character", name: "中间人" }).id;
    const neighbor = createEntity(temp.db, { type: "character", name: "邻居者" }).id;
    const sceneBuddy = createEntity(temp.db, { type: "character", name: "同场者" }).id;

    link(a, x, "ally");
    link(neighbor, x, "ally");
    appearsIn(a, "sc-1");
    appearsIn(sceneBuddy, "sc-1");

    const { suggestions } = runSuggestConnections(makeCtx(), { entity_id: a })!;
    const byTarget = new Map(suggestions.map((s) => [s.target_id, s]));
    expect(byTarget.has(neighbor)).toBe(true);
    expect(byTarget.get(neighbor)!.reason).toContain("中间人");
    expect(suggestions[0].target_id).toBe(sceneBuddy);
    expect(suggestions[0].reason).toContain("共同出现");
  });

  it("已有直接关系的候选跳过；软删角色不出现", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    const linked = createEntity(temp.db, { type: "character", name: "已有关系" }).id;
    const shared = createEntity(temp.db, { type: "character", name: "同场者" }).id;
    const deleted = createEntity(temp.db, { type: "character", name: "幽灵" }).id;

    link(a, linked, "ally");
    appearsIn(a, "sc-1");
    appearsIn(shared, "sc-1");
    appearsIn(deleted, "sc-1");
    softDeleteEntity(temp.db, deleted, T0);

    const { suggestions } = runSuggestConnections(makeCtx(), { entity_id: a })!;
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].target_id).toBe(shared);
  });
});

describe("suggest_connections 边界", () => {
  it("无信号/无候选 → 空建议；实体不存在或软删 → null", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "独行侠" }).id;
    const b = createEntity(temp.db, { type: "character", name: "另一个人" }).id;
    expect(runSuggestConnections(makeCtx(), { entity_id: a })).toEqual({ suggestions: [] });
    expect(runSuggestConnections(makeCtx(), { entity_id: "char-999" })).toBeNull();
    softDeleteEntity(temp.db, b, T0);
    expect(runSuggestConnections(makeCtx(), { entity_id: b })).toBeNull();
  });

  it("signal 已中止 → 抛错", () => {
    writeOutlineFile(temp.dir, seedOutlineTree());
    const a = createEntity(temp.db, { type: "character", name: "阿强" }).id;
    const controller = new AbortController();
    controller.abort();
    expect(() => runSuggestConnections(makeCtx(), { entity_id: a }, controller.signal)).toThrow(/中止/);
  });
});
