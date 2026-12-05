// 章正文历史快照查询层测试（document_snapshots，2026-11；2026-12 改年龄分桶）
// 覆盖：节流（不足间隔不压）/ 去重（最新一份同内容不压）/ force 绕过节流（去重仍生效）/
// 年龄桶（最近 N + 每日 / 每周各留最新 1 份，更旧丢弃）/ 坏时间戳与未来时间 /
// 单章上限 / 全局字数预算（两者都从最旧删、只按 seq）/ 列表 seq 降序（同 created_at 也稳定）/
// 单份读取必须同时命中 owner（跨章不可读）/ purge 级联删快照。
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CHAPTER_SNAPSHOT_MIN_INTERVAL_MS,
  MAX_SNAPSHOTS_PER_DOCUMENT,
  SNAPSHOT_BUDGET_MULTIPLIER,
  SNAPSHOT_DAILY_BUCKETS,
  SNAPSHOT_RECENT_KEEP,
  SNAPSHOT_WEEKLY_BUCKETS,
} from "@whispering233/ai-editor-shared";
import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { upsertDocument } from "./document.js";
import {
  deleteSnapshotsByOwner,
  getSnapshot,
  insertSnapshotIfDue,
  listSnapshots,
  trimSnapshots,
} from "./document-snapshots.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = "2026-12-01T00:00:00Z";
const NOW_MS = Date.parse(NOW);
const T0 = "2026-11-01T10:00:00Z";
/** 同一秒的 `now`（同秒多次保存：排序只能靠 seq） */
const T1 = "2026-11-01T10:00:01Z";

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-snapshots-"));
  db = openDatabase(join(dir, "data.db"));
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

/** 写一段章正文（只为给全局预算提供「该书正文总量」基数；charCount 与正文长度一致） */
function seedChapter(ch: string, chars: number): void {
  upsertDocument(db, {
    ownerKind: "chapter",
    ownerId: ch,
    content: "[]",
    contentText: "字".repeat(chars),
    now: T0,
  });
}

/** 压一份快照（content 必须互不相同，否则被去重） */
function push(ch: string, n: number, charCount: number, now = T1, force = true): boolean {
  return insertSnapshotIfDue(db, {
    ownerKind: "chapter",
    ownerId: ch,
    content: `[{"id":"b${n}"}]`,
    charCount,
    now,
    force,
  }).inserted;
}

/** 某年龄（天，支持小数）的时刻，以 NOW 为基准 */
function isoAtAge(ageDays: number): string {
  return new Date(NOW_MS - ageDays * DAY_MS).toISOString();
}

/** 以指定年龄压快照（年龄越大越旧；调用方按从旧到新压，保证 seq 与年龄同向） */
function pushAged(ch: string, n: number, charCount: number, ageDays: number): boolean {
  return push(ch, n, charCount, isoAtAge(ageDays));
}

/** 该章快照 seq 列表（升序 = 最旧→最新） */
function seqs(ch: string): number[] {
  return listSnapshots(db, "chapter", ch)
    .map((s) => s.seq)
    .sort((a, b) => a - b);
}

/** 该章快照的年龄（天，按 NOW 计算；坏时间戳为 NaN） */
function agesOf(ch: string): number[] {
  return listSnapshots(db, "chapter", ch).map((s) => (NOW_MS - Date.parse(s.createdAt)) / DAY_MS);
}

describe("insertSnapshotIfDue（节流 + 去重）", () => {
  it("首份无条件压入；同内容再压 → 去重跳过（列表里只有一份）", () => {
    seedChapter("ch-1", 10);
    expect(push("ch-1", 1, 10, T1)).toBe(true);
    // 同一份旧内容再次到期（时间早已过间隔）仍被去重拦住
    expect(push("ch-1", 1, 10, "2027-01-01T00:00:00Z")).toBe(false);
    expect(listSnapshots(db, "chapter", "ch-1")).toHaveLength(1);
  });

  it("节流：距最后一份不足 CHAPTER_SNAPSHOT_MIN_INTERVAL_MS 跳过，超过间隔后再压", () => {
    seedChapter("ch-1", 10);
    push("ch-1", 1, 10, T1); // 首份（无基准，不受节流）
    const justInside = new Date(Date.parse(T1) + CHAPTER_SNAPSHOT_MIN_INTERVAL_MS - 1).toISOString();
    expect(push("ch-1", 2, 10, justInside, false)).toBe(false);
    expect(listSnapshots(db, "chapter", "ch-1")).toHaveLength(1);

    const justOutside = new Date(Date.parse(T1) + CHAPTER_SNAPSHOT_MIN_INTERVAL_MS).toISOString();
    expect(push("ch-1", 2, 10, justOutside, false)).toBe(true);
    expect(listSnapshots(db, "chapter", "ch-1")).toHaveLength(2);
  });

  it("force（恢复前强压）绕过节流；去重仍生效", () => {
    seedChapter("ch-1", 10);
    push("ch-1", 1, 10, T1);
    // 节流窗口内：非 force 不压、force 压
    expect(push("ch-1", 2, 10, T1, false)).toBe(false);
    expect(push("ch-1", 2, 10, T1, true)).toBe(true);
    // force 也不重复压同一份内容
    expect(push("ch-1", 2, 10, T1, true)).toBe(false);
    expect(listSnapshots(db, "chapter", "ch-1")).toHaveLength(2);
  });

  it("按章隔离：A 章的节流/去重基准不拦 B 章", () => {
    seedChapter("ch-1", 10);
    seedChapter("ch-2", 10);
    push("ch-1", 1, 10, T1);
    expect(push("ch-2", 1, 10, T1, false)).toBe(true); // B 章无基准 → 不受 A 章节流影响
    expect(listSnapshots(db, "chapter", "ch-2")).toHaveLength(1);
  });
});

describe("trimSnapshots（年龄分桶 + 两个上限，均删最旧）", () => {
  it(`最近 ${SNAPSHOT_RECENT_KEEP} 份无条件保留；同刻 10 份只留最近 N 份`, () => {
    seedChapter("ch-1", 10);
    for (let n = 0; n < 10; n++) push("ch-1", n, 10, T1);

    const before = seqs("ch-1");
    expect(trimSnapshots(db, "chapter", "ch-1", T1)).toBe(10 - SNAPSHOT_RECENT_KEEP);

    const kept = seqs("ch-1");
    expect(kept).toEqual(before.slice(-SNAPSHOT_RECENT_KEEP));
    expect(listSnapshots(db, "chapter", "ch-1")).toHaveLength(SNAPSHOT_RECENT_KEEP);
  });

  it("每日 7 桶 + 每周 4 桶各留最新 1 份，更旧丢弃", () => {
    seedChapter("ch-1", 10);
    // 从最旧压到最新，保证 seq 顺序与年龄同向；多放 5 天用来看「更旧丢弃」。
    const oldestAge = SNAPSHOT_DAILY_BUCKETS + SNAPSHOT_WEEKLY_BUCKETS * 7 + 5;
    for (let age = oldestAge; age >= 0; age--) {
      expect(pushAged("ch-1", age, 10, age)).toBe(true);
    }

    const trimmed = trimSnapshots(db, "chapter", "ch-1", NOW);
    expect(trimmed).toBe(oldestAge + 1 - (SNAPSHOT_DAILY_BUCKETS + SNAPSHOT_WEEKLY_BUCKETS));

    const keptAges = agesOf("ch-1").sort((a, b) => a - b);
    const expected = [
      ...Array.from({ length: SNAPSHOT_DAILY_BUCKETS }, (_, i) => i),
      ...Array.from({ length: SNAPSHOT_WEEKLY_BUCKETS }, (_, i) => SNAPSHOT_DAILY_BUCKETS + i * 7),
    ];
    expect(keptAges).toEqual(expected);
    expect(keptAges.some((age) => age > SNAPSHOT_DAILY_BUCKETS + (SNAPSHOT_WEEKLY_BUCKETS - 1) * 7)).toBe(false);
  });

  it("同一个桶里只留最新的一份（4.0 天保留，4.5 天丢弃）", () => {
    seedChapter("ch-1", 10);
    pushAged("ch-1", 1, 10, 4.5); // 先压旧的那份
    pushAged("ch-1", 2, 10, 4); // 再压同一桶里较新的一份
    for (const age of [3, 2, 1, 0]) pushAged("ch-1", 10 + age, 10, age);

    trimSnapshots(db, "chapter", "ch-1", NOW);

    const keptAges = agesOf("ch-1");
    expect(keptAges).toContain(4);
    expect(keptAges).not.toContain(4.5);
  });

  it("坏时间戳 / 未来时间按保留处理（不超过上限时都留下）", () => {
    seedChapter("ch-1", 10);
    expect(push("ch-1", 1, 10, "not-a-date")).toBe(true);
    expect(push("ch-1", 2, 10, "2027-01-01T00:00:00Z")).toBe(true);

    expect(trimSnapshots(db, "chapter", "ch-1", NOW)).toBe(0);
    expect(listSnapshots(db, "chapter", "ch-1")).toHaveLength(2);
  });

  it("坏时间戳超过上限时仍按 seq 从旧裁，坏值不豁免", () => {
    seedChapter("ch-1", 10);
    for (let n = 0; n < MAX_SNAPSHOTS_PER_DOCUMENT + 2; n++) push("ch-1", n, 10, "not-a-date");
    const before = seqs("ch-1");

    trimSnapshots(db, "chapter", "ch-1", NOW);

    expect(seqs("ch-1")).toEqual(before.slice(-MAX_SNAPSHOTS_PER_DOCUMENT));
  });

  it("全局预算：分桶裁剪后仍从最旧删，保留最新一段", () => {
    seedChapter("ch-1", 2); // 全书正文总量 = 2 字 → 预算 = 2 × 倍数 = 30
    const budgetChars = 2 * SNAPSHOT_BUDGET_MULTIPLIER;
    for (let age = MAX_SNAPSHOTS_PER_DOCUMENT - 1; age >= 0; age--) {
      pushAged("ch-1", age, 10, age); // 15 份 × 10 字 = 150 字，超过预算
    }

    trimSnapshots(db, "chapter", "ch-1", NOW);

    const all = listSnapshots(db, "chapter", "ch-1");
    const keptChars = all.reduce((sum, s) => sum + s.charCount, 0);
    expect(keptChars).toBeLessThanOrEqual(budgetChars);
    expect(all).toHaveLength(budgetChars / 10); // 每份 10 字，恰好留到预算上限
    expect(all.map((s) => s.seq)).toEqual(seqs("ch-1").slice(-3).reverse());
    expect(agesOf("ch-1").sort((a, b) => a - b)).toEqual([0, 1, 2]);
  });

  it("无快照 / 未超限时裁剪是空操作（不误删）", () => {
    seedChapter("ch-1", 10);
    expect(trimSnapshots(db, "chapter", "ch-1", NOW)).toBe(0); // 无行
    push("ch-1", 1, 10, NOW);
    expect(trimSnapshots(db, "chapter", "ch-1", NOW)).toBe(0);
    expect(listSnapshots(db, "chapter", "ch-1")).toHaveLength(1);
  });
});

describe("listSnapshots / getSnapshot", () => {
  it("同一 created_at 的多份按 seq 降序稳定返回（排序键是 seq，不是时间）", () => {
    seedChapter("ch-1", 10);
    const pushed = [push("ch-1", 1, 10), push("ch-1", 2, 10), push("ch-1", 3, 10)];
    expect(pushed).toEqual([true, true, true]);

    const list = listSnapshots(db, "chapter", "ch-1");
    expect(list.map((s) => s.createdAt)).toEqual([T1, T1, T1]); // 前置：时间完全相同
    expect(list.map((s) => s.seq)).toEqual([...list.map((s) => s.seq)].sort((a, b) => b - a));
 // 新→旧与压入顺序一致：最新的那份是最后压入的内容
    expect(getSnapshot(db, "chapter", "ch-1", list[0]!.seq)!.content).toBe('[{"id":"b3"}]');
    expect(getSnapshot(db, "chapter", "ch-1", list[2]!.seq)!.content).toBe('[{"id":"b1"}]');
  });

  it("单份读取必须同时命中 owner：别的章的 seq 读不到（seq 全局自增）", () => {
    seedChapter("ch-1", 10);
    seedChapter("ch-2", 10);
    push("ch-1", 1, 10);
    const [seq] = seqs("ch-1");
    expect(getSnapshot(db, "chapter", "ch-1", seq!)).not.toBeNull();
    expect(getSnapshot(db, "chapter", "ch-2", seq!)).toBeNull();
    expect(getSnapshot(db, "chapter", "ch-1", seq! + 999)).toBeNull();
  });

  it("deleteSnapshotsByOwner：只删该章的（purge 级联），幂等", () => {
    seedChapter("ch-1", 10);
    seedChapter("ch-2", 10);
    push("ch-1", 1, 10);
    push("ch-2", 2, 10);

    expect(deleteSnapshotsByOwner(db, "chapter", "ch-1")).toBe(1);
    expect(listSnapshots(db, "chapter", "ch-1")).toEqual([]);
    expect(listSnapshots(db, "chapter", "ch-2")).toHaveLength(1);
    expect(deleteSnapshotsByOwner(db, "chapter", "ch-1")).toBe(0);
  });
});