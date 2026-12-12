import { beforeEach, describe, expect, it } from "vitest";
import { join } from "node:path";

import type { DeltaChange, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { type Db } from "../connection.js";
import { tempDb } from "../test-support/index.js";
import { createEntity } from "./entity.js";
import { insertDelta, getDeltaRow, listDanglingDeltas, listDeltasByNode, listDeltasByNodes, listDeltasByTarget } from "./delta.js";
import { findOutlineNode, readOutlineFile, writeOutlineFile } from "../storage/outline.js";

const temp = tempDb("ai-editor-db-delta-");
let dir: string;
let db: Db;

beforeEach(() => {
  dir = temp.dir;
  db = temp.open();
});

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

function seedBase(): { charA: string } {
  writeOutlineFile(dir, seedOutlineTree());
  const charA = createEntity(db, { type: "character", name: "阿强" });
  return { charA: charA.id };
}

function change(field: string, from: string, to: string): DeltaChange[] {
  return [{ field, op: "update", from, to }];
}

function softDeleteScene(sceneId: string): void {
  const tree = readOutlineFile(dir);
  const sc = findOutlineNode(tree, sceneId)!;
  sc.deleted = true;
  sc.deleted_at = T0;
  writeOutlineFile(dir, tree);
}

describe("insertDelta", () => {
  it("order 全局单调递增：连续插入（不同 node/target）为 1、2；同节点内也递增", () => {
    const { charA } = seedBase();
    const d1 = insertDelta(db, {
      nodeId: "sc-1",
      targetType: "character",
      targetId: charA,
      changes: change("combat_power", "100", "150"),
      description: "第一次",
    });
    const d2 = insertDelta(db, {
      nodeId: "sc-2",
      targetType: "character",
      targetId: charA,
      changes: change("age", "20", "21"),
      description: "第二次",
    });
    const d3 = insertDelta(db, {
      nodeId: "sc-1",
      targetType: "outline_node",
      targetId: "sc-2",
      changes: change("summary", "旧", "新"),
      description: "第三次",
    });
    expect([d1.order, d2.order, d3.order]).toEqual([1, 2, 3]);
    const rows = db
      .prepare('SELECT id, "order" FROM delta_records ORDER BY "order" ASC')
      .all() as Array<{ id: string; order: number }>;
    expect(rows.map((r) => r.order)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.id)).toEqual([d1.id, d2.id, d3.id]);
  });

  it("返回行完整：delta- 前缀、changes 解析为数组、created_at/updated_at 为 ISO、deleted_at null", () => {
    const { charA } = seedBase();
    const changes: DeltaChange[] = [
      { field: "combat_power", op: "update", from: "100", to: "150" },
      { field: "tags", op: "add", value: "剑客" },
    ];
    const row = insertDelta(db, {
      nodeId: "sc-1",
      targetType: "character",
      targetId: charA,
      changes,
      description: "张三获得断剑认可",
    });
    expect(row.id).toMatch(/^delta-/);
    expect(row.node_id).toBe("sc-1");
    expect(row.target_type).toBe("character");
    expect(row.target_id).toBe(charA);
    expect(row.changes).toEqual(changes);
    expect(row.description).toBe("张三获得断剑认可");
    expect(row.order).toBe(1);
    expect(Number.isNaN(Date.parse(row.created_at))).toBe(false);
    expect(row.created_at).toBe(row.updated_at);
    expect(row.deleted_at).toBeNull();
    const stored = db
      .prepare("SELECT changes FROM delta_records WHERE id = ?")
      .get(row.id) as { changes: string };
    expect(JSON.parse(stored.changes)).toEqual(changes);
  });
});

describe("listDeltasByNode", () => {
  it("基础：只返回该节点 Delta、按 order 升序；无记录 → 空数组", () => {
    const { charA } = seedBase();
    const d1 = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "一" });
    const d2 = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "二" });
    insertDelta(db, { nodeId: "sc-2", targetType: "character", targetId: charA, changes: change("c", "1", "2"), description: "三" });

    const records = listDeltasByNode(db, "sc-1", dir);
    expect(records).toHaveLength(2);
    expect(records.map((r) => r.id)).toEqual([d1.id, d2.id]);
    expect(records.map((r) => r.order)).toEqual([1, 2]);
    expect(records[0].description).toBe("一");
    expect(listDeltasByNode(db, "ch-1", dir)).toEqual([]);
  });

  it("targetName 联表：实体 target → entities.name；大纲节点 target → outline.json title；目标不存在 → 省略", () => {
    const { charA } = seedBase();
    const toEntity = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "实体目标" });
    const toOutline = insertDelta(db, { nodeId: "sc-1", targetType: "outline_node", targetId: "sc-2", changes: change("b", "1", "2"), description: "大纲目标" });
    const toMissingOutline = insertDelta(db, { nodeId: "sc-1", targetType: "outline_node", targetId: "sc-999", changes: change("c", "1", "2"), description: "缺失大纲目标" });
    const toMissingEntity = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: "char-999", changes: change("d", "1", "2"), description: "缺失实体目标" });

    const records = listDeltasByNode(db, "sc-1", dir);
    expect(records).toHaveLength(4);
    const byId = new Map(records.map((r) => [r.id, r]));
    expect(byId.get(toEntity.id)!.targetName).toBe("阿强");
    expect(byId.get(toOutline.id)!.targetName).toBe("场景二");
    expect(byId.get(toMissingOutline.id)!.targetName).toBeUndefined();
    expect(byId.get(toMissingEntity.id)!.targetName).toBeUndefined();
  });

  it("changes 坏行防御：列非 JSON 字符串 → 该条仍返回且 changes 为 []（单条坏行不打挂整表）", () => {
    const { charA } = seedBase();
    const d1 = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "一" });
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "二" });
    db.prepare("UPDATE delta_records SET changes = 'not-json' WHERE id = ?").run(d1.id);

    const records = listDeltasByNode(db, "sc-1", dir);
    expect(records).toHaveLength(2);
    const byId = new Map(records.map((r) => [r.id, r]));
    expect(byId.get(d1.id)!.changes).toEqual([]);
    expect(records.find((r) => r.id !== d1.id)!.changes).toEqual(change("b", "1", "2"));
  });
});

describe("listDeltasByNode 可见性三态（任一命中即过滤）", () => {
  it("a. delta 自身软删 → 过滤", () => {
    const { charA } = seedBase();
    const d1 = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "一" });
    const d2 = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "二" });
    db.prepare("UPDATE delta_records SET deleted_at = ? WHERE id = ?").run(T0, d1.id);

    const records = listDeltasByNode(db, "sc-1", dir);
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(d2.id);
  });

  it("b. 触发节点软删（outline.json deleted=true）→ 该节点全部 Delta 过滤；其他节点不受影响", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "一" });
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "二" });
    const other = insertDelta(db, { nodeId: "sc-2", targetType: "character", targetId: charA, changes: change("c", "1", "2"), description: "三" });
    softDeleteScene("sc-1");

    expect(listDeltasByNode(db, "sc-1", dir)).toEqual([]);
    expect(listDeltasByNode(db, "sc-2", dir).map((r) => r.id)).toEqual([other.id]);
  });

  it("c. 目标实体软删 → 该条过滤（直接 UPDATE entities 验证 JS 层集合，不触发级联标删）", () => {
    const { charA } = seedBase();
    const charB = createEntity(db, { type: "character", name: "阿珍" });
    const toA = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "指向阿强" });
    const toB = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charB.id, changes: change("b", "1", "2"), description: "指向阿珍" });
    db.prepare("UPDATE entities SET deleted_at = ? WHERE id = ?").run(T0, charA);

    const records = listDeltasByNode(db, "sc-1", dir);
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(toB.id);
    const deltaDeletedAt = db
      .prepare("SELECT deleted_at FROM delta_records WHERE id = ?")
      .get(toA.id) as { deleted_at: string | null };
    expect(deltaDeletedAt.deleted_at).toBeNull();
  });

  it("c2. 目标为大纲节点且节点软删 → 过滤；还原后可见性恢复（targetName 恢复）", () => {
    seedBase();
    insertDelta(db, { nodeId: "sc-1", targetType: "outline_node", targetId: "sc-2", changes: change("a", "1", "2"), description: "指向场景二" });
    softDeleteScene("sc-2");
    expect(listDeltasByNode(db, "sc-1", dir)).toEqual([]);

    const tree = readOutlineFile(dir);
    const sc2 = findOutlineNode(tree, "sc-2")!;
    sc2.deleted = false;
    delete (sc2 as { deleted_at?: string }).deleted_at;
    writeOutlineFile(dir, tree);

    const records = listDeltasByNode(db, "sc-1", dir);
    expect(records).toHaveLength(1);
    expect(records[0].targetName).toBe("场景二");
  });

  it("d. 触发节点缺失（脏引用：节点已物理删除但 delta 残留）→ 该节点全部 Delta 不可见", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "一" });
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "二" });
    const other = insertDelta(db, { nodeId: "sc-2", targetType: "character", targetId: charA, changes: change("c", "1", "2"), description: "三" });
    const tree = readOutlineFile(dir);
    const chapter = findOutlineNode(tree, "ch-1");
    if (chapter?.type !== "chapter") throw new Error("fixture 缺失 ch-1");
    chapter.children = chapter.children!.filter((c) => c.id !== "sc-1");
    writeOutlineFile(dir, tree);

    expect(listDeltasByNode(db, "sc-1", dir)).toEqual([]);
    expect(listDeltasByNode(db, "sc-2", dir).map((r) => r.id)).toEqual([other.id]);
  });
});

describe("listDeltasByNodes（卡 2.6 批量：computeState 章序前缀收集专用）", () => {
  it("空 nodeIds → 空结果且**不读文件**（传不存在的目录也不抛错）", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "ch-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "一" });
    expect(listDeltasByNodes(db, [], join(dir, "no-such-dir"))).toEqual([]);
  });

  it("差分等价：批量结果 = 逐节点 listDeltasByNode 并集（全局 order 升序），含 targetName 两路径", () => {
    const { charA } = seedBase();
    const hook = createEntity(db, { type: "hook", name: "伏笔甲" });
    insertDelta(db, { nodeId: "ch-1", targetType: "character", targetId: charA, changes: change("motivation", "a", "b"), description: "ch1-char" });
    insertDelta(db, { nodeId: "ch-1", targetType: "hook", targetId: hook.id, changes: change("status", "planted", "progressing"), description: "ch1-hook" });
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("race", "人", "仙"), description: "sc1-char" });

    const nodeIds = ["ch-1", "sc-1", "sc-2", "missing-node"];
    const batch = listDeltasByNodes(db, nodeIds, dir);
    const perNode = nodeIds
      .flatMap((id) => listDeltasByNode(db, id, dir))
      .sort((a, b) => a.order - b.order);

    expect(batch).toEqual(perNode);
    expect(batch.map((d) => d.description)).toEqual(["ch1-char", "ch1-hook", "sc1-char"]);
    expect(batch[1].targetName).toBe("伏笔甲");
    expect(batch[2].targetName).toBe("阿强");
  });

  it("可见性三态按行生效：触发节点软删 / 触发节点缺失 / 目标实体软删 → 行被丢，其他节点不受影响", () => {
    const { charA } = seedBase();
    const charB = createEntity(db, { type: "character", name: "阿珍" });
    const keep = insertDelta(db, { nodeId: "ch-1", targetType: "character", targetId: charB.id, changes: change("a", "1", "2"), description: "保留" });
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "触发节点软删" });
    insertDelta(db, { nodeId: "sc-2", targetType: "character", targetId: charA, changes: change("c", "1", "2"), description: "目标实体软删" });
    db.prepare("UPDATE entities SET deleted_at = ? WHERE id = ?").run(T0, charA);
    softDeleteScene("sc-1");

    const batch = listDeltasByNodes(db, ["ch-1", "sc-1", "sc-2"], dir);
    expect(batch.map((d) => d.id)).toEqual([keep.id]);
    const perNode = ["ch-1", "sc-1", "sc-2"]
      .flatMap((id) => listDeltasByNode(db, id, dir))
      .sort((a, b) => a.order - b.order);
    expect(batch).toEqual(perNode);
  });

  it("节点全部不可见（触发节点缺失）→ 空数组，不抛错", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "一" });
    const tree = readOutlineFile(dir);
    const chapter = findOutlineNode(tree, "ch-1");
    if (chapter?.type !== "chapter") throw new Error("fixture 缺失 ch-1");
    chapter.children = chapter.children!.filter((c) => c.id !== "sc-1");
    writeOutlineFile(dir, tree);

    expect(listDeltasByNodes(db, ["sc-1"], dir)).toEqual([]);
  });
});

describe("listDeltasByTarget（S6.3 工具 get_delta_history 下沉）", () => {
  it("按目标实体返回全部记录：跨节点聚合 + 全局 order ASC（时间序）+ targetName 联表", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "vol-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "卷级" });
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "场景级" });
    insertDelta(db, { nodeId: "ch-1", targetType: "character", targetId: charA, changes: change("c", "1", "2"), description: "章级" });

    const records = listDeltasByTarget(db, charA, dir);
    expect(records.map((r) => r.description)).toEqual(["卷级", "场景级", "章级"]);
    for (const r of records) {
      expect(r.targetId).toBe(charA);
      expect(r.targetName).toBe("阿强");
    }
  });

  it("只返回目标匹配的记录：同节点指向其他实体的 delta 不混入", () => {
    const { charA } = seedBase();
    const charB = createEntity(db, { type: "character", name: "阿珍" }).id;
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "指向阿强" });
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charB, changes: change("b", "1", "2"), description: "指向阿珍" });

    const records = listDeltasByTarget(db, charA, dir);
    expect(records).toHaveLength(1);
    expect(records[0].description).toBe("指向阿强");
  });

  it("可见性三态：delta 自身软删 / 触发节点软删均过滤（与 listDeltasByNode 同语义）", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "vol-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "卷级" });
    const scDelta = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "场景级" });

    db.prepare("UPDATE delta_records SET deleted_at = ? WHERE id = ?").run(T0, scDelta.id);
    let records = listDeltasByTarget(db, charA, dir);
    expect(records.map((r) => r.description)).toEqual(["卷级"]);

    db.prepare("UPDATE delta_records SET deleted_at = NULL WHERE id = ?").run(scDelta.id);
    softDeleteScene("sc-1");
    records = listDeltasByTarget(db, charA, dir);
    expect(records.map((r) => r.description)).toEqual(["卷级"]);
  });

  it("目标端点软删（实体 / 大纲节点）→ 过滤；大纲 target 联表名（outline.json title）", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "指向阿强" });
    db.prepare("UPDATE entities SET deleted_at = ? WHERE id = ?").run(T0, charA);
    expect(listDeltasByTarget(db, charA, dir)).toEqual([]);
    db.prepare("UPDATE entities SET deleted_at = NULL WHERE id = ?").run(charA);

    insertDelta(db, { nodeId: "sc-1", targetType: "outline_node", targetId: "sc-2", changes: change("c", "1", "2"), description: "指向场景二" });
    const nodeRecords = listDeltasByTarget(db, "sc-2", dir);
    expect(nodeRecords).toHaveLength(1);
    expect(nodeRecords[0].targetName).toBe("场景二");
    softDeleteScene("sc-2");
    expect(listDeltasByTarget(db, "sc-2", dir)).toEqual([]);
  });

  it("触发节点缺失（脏引用）→ 该条不可见；无记录 → 空数组", () => {
    const { charA } = seedBase();
    expect(listDeltasByTarget(db, charA, dir)).toEqual([]);
    expect(listDeltasByTarget(db, "char-999", dir)).toEqual([]);

    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "一" });
    const tree = readOutlineFile(dir);
    const chapter = findOutlineNode(tree, "ch-1");
    if (chapter?.type !== "chapter") throw new Error("fixture 缺失 ch-1");
    chapter.children = chapter.children!.filter((c) => c.id !== "sc-1");
    writeOutlineFile(dir, tree);
    expect(listDeltasByTarget(db, charA, dir)).toEqual([]);
  });
});

describe("getDeltaRow（S7.5 提案快照重校验）", () => {
  it("正常行取回：与 insertDelta 返回行一致（changes 已解析、updated_at 原样）", () => {
    const { charA } = seedBase();
    const row = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "快照引用" });
    expect(getDeltaRow(db, row.id)).toEqual(row);
  });

  it("不存在 / 自身软删（deleted_at 非空）→ null", () => {
    const { charA } = seedBase();
    expect(getDeltaRow(db, "delta-missing")).toBeNull();
    const row = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "已软删" });
    db.prepare("UPDATE delta_records SET deleted_at = ? WHERE id = ?").run(T0, row.id);
    expect(getDeltaRow(db, row.id)).toBeNull();
  });
});

describe("listDanglingDeltas（S6.4 工具 find_orphan_elements 下沉）", () => {
  function purgeNode(nodeId: string): void {
    const tree = readOutlineFile(dir);
    const chapter = findOutlineNode(tree, "ch-1");
    if (chapter?.type !== "chapter") throw new Error("fixture 缺失 ch-1");
    chapter.children = chapter.children!.filter((c) => c.id !== nodeId);
    writeOutlineFile(dir, tree);
  }

  it("正常 delta（触发/目标均健在）不列入；触发节点软删 / 缺失分别标注 trigger_deleted / trigger_missing", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "vol-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "正常" });
    const soft = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("b", "1", "2"), description: "触发已软删" });
    insertDelta(db, { nodeId: "sc-2", targetType: "character", targetId: charA, changes: change("c", "1", "2"), description: "触发已缺失" });

    softDeleteScene("sc-1");
    purgeNode("sc-2");

    const dangling = listDanglingDeltas(db, dir);
    expect(dangling).toHaveLength(2);
    const byDesc = new Map(dangling.map((d) => [d.description, d]));
    expect(byDesc.get("触发已软删")).toMatchObject({ id: soft.id, reason: "trigger_deleted" });
    expect(byDesc.get("触发已缺失")).toMatchObject({ reason: "trigger_missing" });
  });

  it("目标端点软删/缺失分别标注 target_deleted / target_missing；delta 自身软删不列入", () => {
    const { charA } = seedBase();
    const charB = createEntity(db, { type: "character", name: "阿珍" }).id;
    const targetSoft = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "目标已软删" });
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charB, changes: change("b", "1", "2"), description: "目标已缺失" });
    const selfSoft = insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("c", "1", "2"), description: "自身软删" });

    db.prepare("UPDATE entities SET deleted_at = ? WHERE id = ?").run(T0, charA);
    db.prepare("UPDATE entities SET deleted_at = NULL WHERE id = ?").run(charB);
    db.prepare("DELETE FROM entities WHERE id = ?").run(charB);
    db.prepare("UPDATE delta_records SET deleted_at = ? WHERE id = ?").run(T0, selfSoft.id);

    const dangling = listDanglingDeltas(db, dir);
    const byDesc = new Map(dangling.map((d) => [d.description, d]));
    expect(dangling).toHaveLength(2);
    expect(byDesc.get("目标已软删")).toMatchObject({ id: targetSoft.id, reason: "target_deleted" });
    expect(byDesc.get("目标已缺失")).toMatchObject({ reason: "target_missing" });
    expect(byDesc.get("自身软删")).toBeUndefined();
  });

  it("大纲节点目标：节点软删 → target_deleted（未级联）", () => {
    seedBase();
    insertDelta(db, { nodeId: "sc-1", targetType: "outline_node", targetId: "sc-2", changes: change("a", "1", "2"), description: "指向场景二" });
    softDeleteScene("sc-2");
    const dangling = listDanglingDeltas(db, dir);
    expect(dangling).toHaveLength(1);
    expect(dangling[0]).toMatchObject({ targetId: "sc-2", reason: "target_deleted" });
  });

  it("无悬空 → 空数组", () => {
    const { charA } = seedBase();
    insertDelta(db, { nodeId: "sc-1", targetType: "character", targetId: charA, changes: change("a", "1", "2"), description: "正常" });
    expect(listDanglingDeltas(db, dir)).toEqual([]);
  });
});
