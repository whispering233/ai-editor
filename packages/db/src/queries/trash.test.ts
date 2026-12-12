import { beforeEach, describe, expect, it } from "vitest";

import { type Db } from "../connection.js";
import { tempDb } from "../test-support/index.js";
import { createEntity, softDeleteEntity } from "./entity.js";
import { cascadePurge, cascadeRestore, listDeletedEntities, purgeEntity, restoreEntity } from "./trash.js";

const temp = tempDb("ai-editor-db-trash-");
let db: Db;

beforeEach(() => {
  db = temp.open();
});

const T1 = "2026-08-01T00:00:00Z";
const T2 = "2026-08-02T00:00:00Z";
const T3 = "2026-08-03T00:00:00Z";

function seedDelta(targetId: string): void {
  db.prepare(
    'INSERT INTO delta_records (id, node_id, target_type, target_id, changes, description, "order", created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(`delta-${targetId}`, "sc-1", "character", targetId, "[]", "测试", 1, T1, T1);
}

function seedRelation(targetId: string): void {
  db.prepare(
    "INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(`rel-${targetId}`, "character", "char-seed", "hook", targetId, "involves", T1, T1);
}

function seedRelationBetween(relId: string, sourceId: string, targetId: string): void {
  db.prepare(
    "INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(relId, "character", sourceId, "hook", targetId, "involves", T1, T1);
}

function seedDeltaForNode(nodeId: string): void {
  db.prepare(
    'INSERT INTO delta_records (id, node_id, target_type, target_id, changes, description, "order", created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(`delta-${nodeId}`, nodeId, "character", "char-seed", "[]", "测试", 1, T1, T1);
}

describe("listDeletedEntities（GET /api/v1/trash entities 侧）", () => {
  it("只含软删实体，按 deleted_at 倒序，字段 { id, type, name, deletedAt }", () => {
    const a = createEntity(db, { type: "character", name: "甲" });
    const b = createEntity(db, { type: "hook", name: "乙" });
    const c = createEntity(db, { type: "setting", name: "丙" });
    createEntity(db, { type: "location", name: "存活者" });
    softDeleteEntity(db, a.id, T1);
    softDeleteEntity(db, c.id, T2);
    softDeleteEntity(db, b.id, T3);

    expect(listDeletedEntities(db)).toEqual([
      { id: b.id, type: "hook", name: "乙", deletedAt: T3 },
      { id: c.id, type: "setting", name: "丙", deletedAt: T2 },
      { id: a.id, type: "character", name: "甲", deletedAt: T1 },
    ]);
  });

  it("回收站为空 → []", () => {
    createEntity(db, { type: "character", name: "存活" });
    expect(listDeletedEntities(db)).toEqual([]);
  });
});

describe("restoreEntity", () => {
  it("级联还原关系（任一端点）+ Delta（target_id），计数正确；自身 deleted_at 置 NULL + updated_at 刷新", () => {
    const row = createEntity(db, { type: "hook", name: "伏笔" });
    seedRelation(row.id);
    seedDelta(row.id);
    softDeleteEntity(db, row.id, T2);

    const r = restoreEntity(db, "hook", row.id)!;
    expect(r).toEqual({ restoredRelations: 1, restoredDeltas: 1 });
    const raw = db.prepare("SELECT deleted_at, updated_at FROM entities WHERE id = ?").get(row.id) as {
      deleted_at: string | null;
      updated_at: string;
    };
    expect(raw.deleted_at).toBeNull();
    expect(Date.parse(raw.updated_at)).toBeGreaterThanOrEqual(Date.parse(T2));
    expect(raw.updated_at).not.toBe(T2);
    expect(
      (db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get(`rel-${row.id}`) as { deleted_at: string | null }).deleted_at,
    ).toBeNull();
    expect(
      (db.prepare("SELECT deleted_at FROM delta_records WHERE id = ?").get(`delta-${row.id}`) as { deleted_at: string | null }).deleted_at,
    ).toBeNull();
  });

  it("另一端仍软删的关系也被还原（全部还原，不跳过）", () => {
    const a = createEntity(db, { type: "character", name: "甲" });
    const b = createEntity(db, { type: "hook", name: "乙" });
    seedRelationBetween(`rel-${a.id}`, a.id, b.id);
    seedDelta(a.id);
    softDeleteEntity(db, a.id, T2);
    softDeleteEntity(db, b.id, T3);

    const r = restoreEntity(db, "character", a.id)!;
    expect(r).toEqual({ restoredRelations: 1, restoredDeltas: 1 });
    expect(
      (db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get(`rel-${a.id}`) as { deleted_at: string | null }).deleted_at,
    ).toBeNull();
    expect(
      (db.prepare("SELECT deleted_at FROM entities WHERE id = ?").get(b.id) as { deleted_at: string | null }).deleted_at,
    ).not.toBeNull();
    expect(
      (db.prepare("SELECT deleted_at FROM delta_records WHERE id = ?").get(`delta-${a.id}`) as { deleted_at: string | null }).deleted_at,
    ).toBeNull();
  });

  it("幂等：未软删/不存在/类型不匹配 → null 且无副作用", () => {
    const alive = createEntity(db, { type: "character", name: "存活" });
    seedRelation(alive.id);
    const before = db.prepare("SELECT updated_at FROM entities WHERE id = ?").get(alive.id) as { updated_at: string };
    expect(restoreEntity(db, "character", alive.id)).toBeNull();
    expect(
      (db.prepare("SELECT updated_at FROM entities WHERE id = ?").get(alive.id) as { updated_at: string }).updated_at,
    ).toBe(before.updated_at);
    expect(
      (db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get(`rel-${alive.id}`) as { deleted_at: string | null }).deleted_at,
    ).toBeNull();

    expect(restoreEntity(db, "character", "char-999")).toBeNull();
    const b = createEntity(db, { type: "hook", name: "乙" });
    softDeleteEntity(db, b.id, T2);
    expect(restoreEntity(db, "setting", b.id)).toBeNull();
    expect(
      (db.prepare("SELECT deleted_at FROM entities WHERE id = ?").get(b.id) as { deleted_at: string | null }).deleted_at,
    ).not.toBeNull();
  });
});

describe("purgeEntity（物理清除）", () => {
  it("清除实体本体 + 关联关系与 Delta；返回 true", () => {
    const row = createEntity(db, { type: "hook", name: "伏笔" });
    seedRelation(row.id);
    seedDelta(row.id);
    softDeleteEntity(db, row.id, T2);

    expect(purgeEntity(db, "hook", row.id)).toBe(true);
    expect(db.prepare("SELECT id FROM entities WHERE id = ?").get(row.id)).toBeUndefined();
    expect(db.prepare("SELECT id FROM relation_records WHERE id = ?").get(`rel-${row.id}`)).toBeUndefined();
    expect(db.prepare("SELECT id FROM delta_records WHERE id = ?").get(`delta-${row.id}`)).toBeUndefined();
    expect(listDeletedEntities(db)).toEqual([]);
  });

  it("幂等：不存在/类型不匹配 → null 且无副作用", () => {
    expect(purgeEntity(db, "character", "char-999")).toBeNull();
    const row = createEntity(db, { type: "hook", name: "乙" });
    expect(purgeEntity(db, "setting", row.id)).toBeNull();
    expect(db.prepare("SELECT id FROM entities WHERE id = ?").get(row.id)).toBeDefined();
  });

  it("未软删实体也可物理清除（本层不拦截——「仅回收站清理」语义由路由层 S4.3 拦截）", () => {
    const row = createEntity(db, { type: "character", name: "直接清" });
    seedRelation(row.id);
    expect(purgeEntity(db, "character", row.id)).toBe(true);
    expect(db.prepare("SELECT id FROM entities WHERE id = ?").get(row.id)).toBeUndefined();
    expect(db.prepare("SELECT id FROM relation_records WHERE id = ?").get(`rel-${row.id}`)).toBeUndefined();
  });
});

describe("cascadeRestore / cascadePurge（自 outline.ts 下沉，语义不变）", () => {
  it("cascadeRestore：source/target 命中与 node_id 命中的已软删行全部还原，返回计数", () => {
    seedRelationBetween("rel-1", "sc-1", "char-x");
    seedRelationBetween("rel-2", "char-y", "sc-2");
    seedRelationBetween("rel-3", "char-y", "char-x");
    seedDeltaForNode("sc-1");
    seedDeltaForNode("sc-3");
    db.prepare("UPDATE relation_records SET deleted_at = ? WHERE id IN ('rel-1','rel-2','rel-3')").run(T2);
    db.prepare("UPDATE delta_records SET deleted_at = ? WHERE id IN ('delta-sc-1','delta-sc-3')").run(T2);

    const r = cascadeRestore(db, ["sc-1", "sc-2"]);
    expect(r).toEqual({ relations: 2, deltas: 1 });
    const relDeleted = (id: string): string | null =>
      (db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get(id) as { deleted_at: string | null }).deleted_at;
    expect(relDeleted("rel-1")).toBeNull();
    expect(relDeleted("rel-2")).toBeNull();
    expect(relDeleted("rel-3")).not.toBeNull();
    expect(
      (db.prepare("SELECT deleted_at FROM delta_records WHERE id = ?").get("delta-sc-1") as { deleted_at: string | null }).deleted_at,
    ).toBeNull();
    expect(
      (db.prepare("SELECT deleted_at FROM delta_records WHERE id = ?").get("delta-sc-3") as { deleted_at: string | null }).deleted_at,
    ).not.toBeNull();
  });

  it("cascadeRestore：未软删行不动；空集无副作用", () => {
    seedRelationBetween("rel-1", "sc-1", "char-x");
    expect(cascadeRestore(db, [])).toEqual({ relations: 0, deltas: 0 });
    expect(
      (db.prepare("SELECT deleted_at FROM relation_records WHERE id = ?").get("rel-1") as { deleted_at: string | null }).deleted_at,
    ).toBeNull();
  });

  it("cascadePurge：source/target/node_id 命中的行物理删除，未命中保留", () => {
    seedRelationBetween("rel-1", "sc-1", "char-x");
    seedRelationBetween("rel-2", "char-y", "sc-2");
    seedRelationBetween("rel-3", "char-y", "char-x");
    seedDeltaForNode("sc-1");
    seedDeltaForNode("sc-3");

    cascadePurge(db, ["sc-1", "sc-2"]);
    expect(db.prepare("SELECT id FROM relation_records WHERE id = ?").get("rel-1")).toBeUndefined();
    expect(db.prepare("SELECT id FROM relation_records WHERE id = ?").get("rel-2")).toBeUndefined();
    expect(db.prepare("SELECT id FROM relation_records WHERE id = ?").get("rel-3")).toBeDefined();
    expect(db.prepare("SELECT id FROM delta_records WHERE id = ?").get("delta-sc-1")).toBeUndefined();
    expect(db.prepare("SELECT id FROM delta_records WHERE id = ?").get("delta-sc-3")).toBeDefined();
  });

  it("cascadePurge：空集无副作用", () => {
    seedRelationBetween("rel-1", "sc-1", "char-x");
    cascadePurge(db, []);
    expect(db.prepare("SELECT id FROM relation_records WHERE id = ?").get("rel-1")).toBeDefined();
  });
});
