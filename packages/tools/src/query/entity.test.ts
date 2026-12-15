import { describe, expect, it } from "vitest";

import { createEntity, softDeleteEntity } from "@whispering233/ai-editor-db";
import { runGetEntity, runGetEntitySummary, runSearchEntities } from "./entity.js";
import { tempToolFixture } from "../test-support/index.js";

const temp = tempToolFixture("ai-editor-tools-entity-");

const T0 = "2026-08-01T10:00:00Z";

describe("get_entity", () => {
  it("解析 data 字段；类型不一致与已软删返回 null", () => {
    const row = createEntity(temp.db, {
      type: "character",
      name: "阿强",
      data: { role: "主角", status: "alive", abilities: ["剑术"], custom_fields: { 门派: "青城" } },
    });
    const result = runGetEntity(temp.ctx, { type: "character", id: row.id });
    expect(result).not.toBeNull();
    expect(result).toMatchObject({
      id: row.id,
      type: "character",
      name: "阿强",
      data: { role: "主角", status: "alive", abilities: ["剑术"], custom_fields: { 门派: "青城" } },
    });
    expect(Number.isNaN(Date.parse(result!.createdAt))).toBe(false);
    expect(runGetEntity(temp.ctx, { type: "setting", id: row.id })).toBeNull();
    softDeleteEntity(temp.db, row.id, T0);
    expect(runGetEntity(temp.ctx, { type: "character", id: row.id })).toBeNull();
  });
});

describe("search_entities", () => {
  it("query/filters 透传过滤并排除软删实体", () => {
    const a = createEntity(temp.db, {
      type: "character",
      name: "阿强",
      data: { role: "主角", status: "alive", tags: ["门派甲", "主世界"] },
    });
    const b = createEntity(temp.db, {
      type: "character",
      name: "阿珍",
      data: { role: "配角", status: "alive", tags: ["门派甲"] },
    });
    const c = createEntity(temp.db, { type: "character", name: "阿强二号", data: { role: "龙套", status: "dead", tags: [] } });

    expect(runSearchEntities(temp.ctx, { type: "character", query: "阿强" }).items.map((i) => i.id).sort()).toEqual([a.id, c.id].sort());
    expect(runSearchEntities(temp.ctx, { type: "character", query: "阿", filters: { status: "alive" } }).items.map((i) => i.name).sort()).toEqual(["阿强", "阿珍"]);
    expect(runSearchEntities(temp.ctx, { type: "character", query: "阿", filters: { tags: ["门派甲", "主世界"] } }).items.map((i) => i.id)).toEqual([a.id]);

    softDeleteEntity(temp.db, a.id, T0);
    expect(runSearchEntities(temp.ctx, { type: "character", query: "阿" }).items.map((i) => i.id).sort()).toEqual([b.id, c.id].sort());
  });

  it("超过单页上限 → truncated + next_offset；offset 续读后字段消失", () => {
    for (let i = 0; i < 205; i++) {
      createEntity(temp.db, { type: "character", name: `角色${i}` });
    }
    const page1 = runSearchEntities(temp.ctx, { type: "character" });
    expect(page1.items).toHaveLength(200);
    expect(page1.total).toBe(205);
    expect(page1.truncated).toBe(true);
    expect(page1.next_offset).toBe(200);

    const page2 = runSearchEntities(temp.ctx, { type: "character", offset: 200 });
    expect(page2.items).toHaveLength(5);
    expect(page2.total).toBe(205);
    expect(page2.truncated).toBeUndefined();
    expect(page2.next_offset).toBeUndefined();

    const beyond = runSearchEntities(temp.ctx, { type: "character", offset: 300 });
    expect(beyond.items).toEqual([]);
    expect(beyond.truncated).toBeUndefined();
  });

  it("hook 摘要字段透传（status/payoff_timing）", () => {
    createEntity(temp.db, { type: "hook", name: "密信", data: { status: "planted", payoff_timing: "chapter" } });
    createEntity(temp.db, { type: "hook", name: "遗物", data: { status: "resolved", payoff_timing: "book" } });
    const result = runSearchEntities(temp.ctx, { type: "hook", query: "", filters: { status: "planted" } });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].name).toBe("密信");
    expect(result.items[0].summary).toEqual({ status: "planted", payoff_timing: "chapter" });
  });
});

describe("get_entity_summary", () => {
  it("character 摘要透传 total/byRole/topAbilities（软删不计入）", () => {
    createEntity(temp.db, {
      type: "character",
      name: "阿强",
      data: { role: "主角", ability_panel: [{ name: "火系", children: [{ name: "等级", value: 3 }] }, { name: "剑术" }] },
    });
    createEntity(temp.db, {
      type: "character",
      name: "阿珍",
      data: { role: "配角", ability_panel: [{ name: "火系" }, { name: "水系" }] },
    });
    const dead = createEntity(temp.db, { type: "character", name: "阿灭", data: { role: "反派" } });
    softDeleteEntity(temp.db, dead.id, T0);

    expect(runGetEntitySummary(temp.ctx, { type: "character" })).toEqual({
      type: "character",
      total: 2,
      byRole: { 主角: 1, 配角: 1 },
      topAbilities: [
        { ability: "火系", count: 2 },
        { ability: "剑术", count: 1 },
        { ability: "水系", count: 1 },
      ],
    });
  });

  it("空类型返回空摘要", () => {
    expect(runGetEntitySummary(temp.ctx, { type: "character" })).toEqual({
      type: "character",
      total: 0,
      byRole: {},
      topAbilities: [],
    });
  });
});
