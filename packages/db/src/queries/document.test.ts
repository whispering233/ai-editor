// 卡 12.2 块文档读写测试：首写 / 覆盖写（版本戳推进 + created_at 不动）/ 复合主键 / 删除 / 未知 owner
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { deleteDocumentsByOwner, getDocument, getDocumentTextLengths, getDocumentTexts, getDocumentUpdatedAts, listDocumentTexts, searchChapterIds, upsertDocument } from "./document.js";

const T1 = "2026-10-01T10:00:00Z";
const T2 = "2026-10-01T10:05:00Z";

/** 块数组 JSON 字符串（真相载荷——本包不解析内容，原样存取） */
const doc = (text: string): string => JSON.stringify([{ id: "b1", type: "paragraph", content: text }]);

let dir: string;
let db: Db;

/** 直查行数（绕过 helper，验证落库形态而非 helper 自说自话） */
function countRows(): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM document_records").get() as { c: number }).c;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-db-document-"));
  db = openDatabase(join(dir, "data.db"));
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

describe("upsertDocument / getDocument", () => {
  it("首写：行落库（content/content_text 原样、created_at = updated_at = now）", () => {
    const result = upsertDocument(db, {
      ownerKind: "chapter",
      ownerId: "ch-1",
      content: doc("第一章正文"),
      contentText: "第一章正文",
      now: T1,
    });

    expect(result).toEqual({ updatedAt: T1 });
    expect(countRows()).toBe(1);
    expect(getDocument(db, "chapter", "ch-1")).toEqual({
      owner_kind: "chapter",
      owner_id: "ch-1",
      content: doc("第一章正文"),
      content_text: "第一章正文",
      created_at: T1,
      updated_at: T1,
    });
  });

  it("覆盖写：content/content_text 替换、created_at 不动、updated_at 推进（版本戳）", () => {
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-1", content: doc("初稿"), contentText: "初稿", now: T1 });
    const second = upsertDocument(db, {
      ownerKind: "chapter",
      ownerId: "ch-1",
      content: doc("改稿"),
      contentText: "改稿",
      now: T2,
    });

    expect(second).toEqual({ updatedAt: T2 });
    expect(countRows()).toBe(1); // upsert 不产生第二行
    const row = getDocument(db, "chapter", "ch-1")!;
    expect(row.content).toBe(doc("改稿"));
    expect(row.content_text).toBe("改稿");
    expect(row.created_at).toBe(T1); // 首写时间保留
    expect(row.updated_at).toBe(T2);
  });

  it("owner 隔离：同 id 不同 kind / 同 kind 不同 id 各存一行（复合主键）", () => {
    upsertDocument(db, { ownerKind: "chapter", ownerId: "x-1", content: doc("章"), contentText: "章", now: T1 });
    upsertDocument(db, { ownerKind: "reference", ownerId: "x-1", content: doc("资料"), contentText: "资料", now: T1 });
    upsertDocument(db, { ownerKind: "chapter", ownerId: "x-2", content: doc("另一章"), contentText: "另一章", now: T1 });

    expect(countRows()).toBe(3);
    expect(getDocument(db, "chapter", "x-1")!.content_text).toBe("章");
    expect(getDocument(db, "reference", "x-1")!.content_text).toBe("资料");
    expect(getDocument(db, "chapter", "x-2")!.content_text).toBe("另一章");
  });

  it("复合主键 (owner_kind, owner_id) 生效：绕过 helper 直插同 owner 重复行被拒", () => {
    const insert = db.prepare(
      "INSERT INTO document_records (owner_kind, owner_id, content, content_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    );
    insert.run("chapter", "ch-1", "[]", "", T1, T1);
    expect(() => insert.run("chapter", "ch-1", "[]", "", T1, T1)).toThrow(/UNIQUE|PRIMARY/);
  });
});

describe("deleteDocumentsByOwner / 未知 owner", () => {
  it("未知 owner → null（无行不报错）", () => {
    expect(getDocument(db, "chapter", "ch-404")).toBeNull();
    expect(getDocument(db, "reference", "ref-404")).toBeNull();
  });

  it("删除按 owner 精确命中：返回删除行数，只删该 owner 的行，删除后再取为 null", () => {
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-1", content: doc("章"), contentText: "章", now: T1 });
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-2", content: doc("另一章"), contentText: "另一章", now: T1 });

    expect(deleteDocumentsByOwner(db, "chapter", "ch-1")).toBe(1);
    expect(getDocument(db, "chapter", "ch-1")).toBeNull();
    expect(getDocument(db, "chapter", "ch-2")).not.toBeNull(); // 其余 owner 不动
 // 幂等：再删一次为 0
    expect(deleteDocumentsByOwner(db, "chapter", "ch-1")).toBe(0);
    expect(countRows()).toBe(1);
  });
});

describe("getDocumentTexts（实体列表 reference 摘要的批量来源，卡 12.7a）", () => {
  it("一次查询多 owner：命中行给投影、无行不出现、跨 kind 不混入、空集返回空 Map", () => {
    upsertDocument(db, { ownerKind: "reference", ownerId: "ref-1", content: doc("木曰曲直"), contentText: "木曰曲直", now: T1 });
    upsertDocument(db, { ownerKind: "reference", ownerId: "ref-2", content: "[]", contentText: "", now: T1 });
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ref-3", content: "[]", contentText: "不混入", now: T1 });

    expect([...getDocumentTexts(db, "reference", ["ref-1", "ref-2", "ref-404"])]).toEqual([
      ["ref-1", "木曰曲直"], // 空串投影也返回（调用方按空摘要处理）
      ["ref-2", ""],
    ]); // ref-404 无行不出现；ref-3 是 chapter 行，不混入
    expect(getDocumentTexts(db, "reference", []).size).toBe(0);
  });
});

describe("listDocumentTexts（文本分析的章正文全量来源）", () => {
  it("只取指定 owner 类型的全部投影，不按 id 列表、不读块 JSON", () => {
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-1", content: doc("甲"), contentText: "甲", now: T1 });
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-2", content: "[]", contentText: "", now: T2 });
    upsertDocument(db, { ownerKind: "reference", ownerId: "ref-1", content: doc("乙"), contentText: "乙", now: T1 });

    const rows = listDocumentTexts(db, "chapter");
    expect(rows.map((row) => row.ownerId).sort()).toEqual(["ch-1", "ch-2"]);
    expect(rows.find((row) => row.ownerId === "ch-2")?.contentText).toBe(""); // 空投影照常返回
    expect(listDocumentTexts(db, "reference").map((row) => row.ownerId)).toEqual(["ref-1"]);
  });
});

describe("getDocumentTextLengths（大纲章 textLength 的批量来源）", () => {
  it("一次查询多 owner：命中行给长度、无行不出现、跨 kind 不混入、空集返回空 Map", () => {
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-1", content: doc("一二三"), contentText: "一二三", now: T1 });
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-2", content: "[]", contentText: "", now: T1 });
    upsertDocument(db, { ownerKind: "reference", ownerId: "ch-3", content: "[]", contentText: "不混入", now: T1 });

    const lengths = getDocumentTextLengths(db, "chapter", ["ch-1", "ch-2", "ch-404"]);
    expect([...lengths]).toEqual([
      ["ch-1", 3], // JS 字符串长度口径（与端点 charCount 同源）
      ["ch-2", 0],
    ]); // ch-404 无行不出现；ch-3 是 reference 行，不混入
    expect(getDocumentTextLengths(db, "chapter", []).size).toBe(0);
  });
});

describe("getDocumentUpdatedAts（大纲章 documentUpdatedAt 的批量来源）", () => {
  it("一次查询多 owner：命中行给 updated_at、无行不出现、跨 kind 不混入、空集返回空 Map", () => {
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-1", content: "[]", contentText: "一", now: T1 });
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-2", content: "[]", contentText: "二", now: T2 });
    upsertDocument(db, { ownerKind: "reference", ownerId: "ch-3", content: "[]", contentText: "不混入", now: T2 });

    const updatedAts = getDocumentUpdatedAts(db, "chapter", ["ch-1", "ch-2", "ch-404"]);
    expect([...updatedAts]).toEqual([
      ["ch-1", T1],
      ["ch-2", T2], // 多 owner 各取各的时间戳
    ]); // ch-404 无行不出现；ch-3 是 reference 行，不混入
    expect(getDocumentUpdatedAts(db, "chapter", []).size).toBe(0);
    // 覆盖写推进 updated_at（与 PUT /manuscript 的返回值同源）
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-1", content: "[]", contentText: "一", now: T2 });
    expect(getDocumentUpdatedAts(db, "chapter", ["ch-1"]).get("ch-1")).toBe(T2);
  });
});

describe("searchChapterIds（search_manuscript 的检索来源）", () => {
  it("只回 chapter 行的 owner_id、只匹配正文、LIKE 通配符原样透传、无排序（阅读序归调用方）", () => {
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-2", content: "[]", contentText: "断刃峡的风停了", now: T1 });
    upsertDocument(db, { ownerKind: "chapter", ownerId: "ch-1", content: "[]", contentText: "无关正文", now: T1 });
    upsertDocument(db, { ownerKind: "reference", ownerId: "ref-1", content: "[]", contentText: "断刃峡", now: T1 });

    expect(searchChapterIds(db, "断刃峡")).toEqual(["ch-2"]); // ref 行不混入；无排序
    expect(searchChapterIds(db, "断刃")).toEqual(["ch-2"]); // 模糊匹配子串
    expect(searchChapterIds(db, "别处")).toEqual([]);
    expect(searchChapterIds(db, "%刃%")).toEqual(["ch-2"]); // 通配符原样透传（与 listEntities 同口径）
    // 只取 id 不取正文：命中行由 getDocumentTexts 按页取（大库不把全文拉进内存）
    expect(searchChapterIds(db, "正文")).toEqual(["ch-1"]);
  });
});
