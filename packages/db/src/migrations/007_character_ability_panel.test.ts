import { beforeEach, describe, expect, it } from "vitest";

import type { Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { runMigrations } from "../queries/migration.js";
import { entityDataOf, entityUpdatedAtOf, legacyDbAt, tempDb } from "../test-support/index.js";
import { MIGRATIONS } from "./index.js";

let db: Db;
const temp = tempDb("ai-editor-mig-007-");

const T0 = "2026-08-01T00:00:00Z";

interface EntitySeed {
  id: string;
  type: string;
  data: string;
}

beforeEach(() => {
  db = legacyDbAt(temp, {
    version: 6,
    seed: (d) => {
      const seeds: EntitySeed[] = [
        { id: "char-a", type: "character", data: JSON.stringify({ role: "主角", abilities: ["剑术", "炼丹"] }) },
        {
          id: "char-b",
          type: "character",
          data: JSON.stringify({ abilities: ["  剑术  ", "", 42, "炼丹"] }),
        },
        {
          id: "char-c",
          type: "character",
          data: JSON.stringify({
            abilities: ["旧标签"],
            ability_panel: [{ name: "火系", children: [{ name: "等级", value: 3 }] }],
          }),
        },
        { id: "char-d", type: "character", data: JSON.stringify({ abilities: [] }) },
        { id: "char-e", type: "character", data: JSON.stringify({ abilities: ["   "] }) },
        { id: "char-f", type: "character", data: "not-json" },
        { id: "char-g", type: "character", data: "[]" },
        { id: "set-a", type: "setting", data: JSON.stringify({ abilities: ["同名残留"] }) },
      ];
      const insert = d.prepare(
        "INSERT INTO entities (id, type, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const s of seeds) {
        insert.run(s.id, s.type, s.id, s.data, T0, T0);
      }
    },
  });
});

function abilityLeafNames(id: string): string[] {
  const panel = entityDataOf(db, id)?.ability_panel;
  if (!Array.isArray(panel) || panel.length === 0) return [];
  const group = panel[0] as { name?: unknown; children?: unknown };
  if (!Array.isArray(group.children)) return [];
  return group.children.map((c) => String((c as { name?: unknown }).name));
}

describe("迁移 007（character 旧 abilities → ability_panel，2026-09）", () => {
  it("标签迁为「能力」分组叶子（value 留空）+ 旧键移除 + updated_at 刷新 + 版本推进到 SCHEMA_VERSION", () => {
    runMigrations(db, { migrations: MIGRATIONS, dbPath: temp.dbPath });

    expect(getUserVersion(db)).toBe(SCHEMA_VERSION);

    expect(entityDataOf(db, "char-a")).toEqual({
      role: "主角",
      ability_panel: [{ name: "能力", children: [{ name: "剑术" }, { name: "炼丹" }] }],
    });
    expect(entityDataOf(db, "char-a")?.abilities).toBeUndefined();
    expect(entityUpdatedAtOf(db, "char-a")).not.toBe(T0);
  });

  it("标签去空白、丢弃非字符串与空串；顺序保持", () => {
    runMigrations(db, { migrations: MIGRATIONS, dbPath: temp.dbPath });
    expect(abilityLeafNames("char-b")).toEqual(["剑术", "炼丹"]);
    expect(entityDataOf(db, "char-b")?.abilities).toBeUndefined();
  });

  it("不覆盖已有面板：原面板不动、旧 abilities 作为残留保留", () => {
    runMigrations(db, { migrations: MIGRATIONS, dbPath: temp.dbPath });
    expect(entityDataOf(db, "char-c")).toEqual({
      abilities: ["旧标签"],
      ability_panel: [{ name: "火系", children: [{ name: "等级", value: 3 }] }],
    });
    expect(entityUpdatedAtOf(db, "char-c")).toBe(T0);
  });

  it("空数组 / 全空白标签 → 只删键不建面板", () => {
    runMigrations(db, { migrations: MIGRATIONS, dbPath: temp.dbPath });
    expect(entityDataOf(db, "char-d")).toEqual({});
    expect(entityDataOf(db, "char-e")).toEqual({});
    expect(entityUpdatedAtOf(db, "char-d")).not.toBe(T0);
  });

  it("坏 JSON / 非对象 data 跳过；非 character 类型的同名残留不动", () => {
    runMigrations(db, { migrations: MIGRATIONS, dbPath: temp.dbPath });
    expect(entityDataOf(db, "char-f")).toBeNull();
    expect(entityDataOf(db, "char-g")).toEqual([]);
    expect(entityDataOf(db, "set-a")).toEqual({ abilities: ["同名残留"] });
    expect(entityUpdatedAtOf(db, "set-a")).toBe(T0);
  });

  it("幂等：回退版本重跑不改写（叶子不重复、面板不重建）", () => {
    runMigrations(db, { migrations: MIGRATIONS, dbPath: temp.dbPath });
    const after = JSON.stringify(entityDataOf(db, "char-a"));
    const stampAfter = entityUpdatedAtOf(db, "char-a");

    setUserVersion(db, 6);
    runMigrations(db, { migrations: MIGRATIONS, dbPath: temp.dbPath });

    expect(JSON.stringify(entityDataOf(db, "char-a"))).toBe(after);
    expect(entityUpdatedAtOf(db, "char-a")).toBe(stampAfter);
    expect(abilityLeafNames("char-a")).toEqual(["剑术", "炼丹"]);
  });
});
