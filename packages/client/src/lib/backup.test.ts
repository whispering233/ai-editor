import { describe, expect, it } from "vitest";
import { BACKUP_FREQUENCIES } from "@whispering233/ai-editor-shared";
import {
  BACKUP_FREQUENCY_OPTIONS,
  compareBackupTime,
  formatBackupMeta,
  formatBackupTime,
  formatBytes,
  formatSyncRow,
} from "./backup";

describe("formatBackupTime", () => {
  const now = new Date(2026, 7, 13, 12, 0, 0);

  it.each<[string, Array<[string, string]>]>([
    ["当年：MM-DD HH:mm:ss（08-13 10:15:00）", [["2026-08-13T10:15:00", "08-13 10:15:00"]]],
    ["跨年：YY-MM-DD HH:mm:ss（25-12-31 22:30:00）", [["2025-12-31T22:30:00", "25-12-31 22:30:00"]]],
    ["当年 1 月 1 日凌晨补零（01-01 00:05:00）", [["2026-01-01T00:05:00", "01-01 00:05:00"]]],
    ["同分钟内不同秒可区分（与毫秒级文件名配套，快速连备可见差异）", [["2026-08-13T10:15:09", "08-13 10:15:09"], ["2026-08-13T10:15:31", "08-13 10:15:31"]]],
    ["非法输入原样返回（防御：服务端 createdAt 恒有效，仅兜底）", [["not-a-date", "not-a-date"], ["", ""]]],
  ])("%s", (_title, cases) => {
    for (const [input, expected] of cases) expect(formatBackupTime(input, now)).toBe(expected);
  });
});

describe("formatBytes", () => {
  it.each<[string, Array<[number, string]>]>([
    ["B：小于 1 KB", [[0, "0 B"], [512, "512 B"]]],
    ["KB：整数（四舍五入）", [[986 * 1024, "986 KB"], [1024, "1 KB"], [1023, "1023 B"]]],
    ["MB：一位小数", [[1.2 * 1024 * 1024, "1.2 MB"], [10 * 1024 * 1024, "10.0 MB"]]],
    ["防御：非法/负数输入 → 0 B", [[Number.NaN, "0 B"], [-5, "0 B"], [Number.POSITIVE_INFINITY, "0 B"]]],
  ])("%s", (_title, cases) => {
    for (const [input, expected] of cases) expect(formatBytes(input)).toBe(expected);
  });
});

describe("BACKUP_FREQUENCY_OPTIONS（修订：关闭 + 1/5/10/15/30/60，与 shared 对齐）", () => {
  it("选项集与 shared BACKUP_FREQUENCIES 对齐，且「关闭」在首位", () => {
    expect(BACKUP_FREQUENCY_OPTIONS[0]).toEqual({ value: null, label: "关闭" });
    expect(BACKUP_FREQUENCY_OPTIONS.slice(1).map((o) => o.value)).toEqual([...BACKUP_FREQUENCIES]);
  });

  it("label 格式：每 N 分钟", () => {
    expect(BACKUP_FREQUENCY_OPTIONS[1]).toEqual({ value: 1, label: "每 1 分钟" });
    expect(BACKUP_FREQUENCY_OPTIONS[6]).toEqual({ value: 60, label: "每 60 分钟" });
  });

  it('option value 字符串化：null → "null"、数字 → "N"（select 受控 value）', () => {
    expect(String(BACKUP_FREQUENCY_OPTIONS[0].value)).toBe("null");
    expect(String(BACKUP_FREQUENCY_OPTIONS[3].value)).toBe("10");
  });
});

describe("formatBackupMeta（行元信息：设备 · 规模；练习区只有设备）", () => {
  const stats = { characters: 32, settings: 58, chapters: 120 };

  it("小说：设备 + 三项统计 → 中间点分隔", () => {
    expect(formatBackupMeta({ device: "苹果本", stats }, "novel")).toBe("苹果本 · 人物32 · 设定58 · 章120");
  });

  it("小说：统计为 0 照常显示（不当作缺失）", () => {
    expect(formatBackupMeta({ device: "d", stats: { characters: 0, settings: 0, chapters: 0 } }, "novel")).toBe(
      "d · 人物0 · 设定0 · 章0",
    );
  });

  it("练习区：即使存量旧名带全零统计段，也只显示设备", () => {
    expect(formatBackupMeta({ device: "d", stats: { characters: 0, settings: 0, chapters: 0 } }, "practice")).toBe("d");
  });

  it("小说但 stats 缺失（旧包/异常文件）→ 只显示设备，不拼空统计", () => {
    expect(formatBackupMeta({ device: "d" }, "novel")).toBe("d");
  });
});

describe("同步状态区：新旧判定与统一行文案（C 项）", () => {
  it("compareBackupTime：云端新 / 本机新 / 相同 / 缺一侧 → null", () => {
    expect(compareBackupTime({ createdAt: "2026-09-15T02:02:20.000Z" }, { createdAt: "2026-09-15T01:00:00.000Z" })).toBe("remote");
    expect(compareBackupTime({ createdAt: "2026-09-15T01:00:00.000Z" }, { createdAt: "2026-09-15T02:02:20.000Z" })).toBe("local");
    expect(compareBackupTime({ createdAt: "2026-09-15T01:00:00.000Z" }, { createdAt: "2026-09-15T01:00:00.000Z" })).toBe("same");
    expect(compareBackupTime(null, { createdAt: "2026-09-15T01:00:00.000Z" })).toBeNull();
    expect(compareBackupTime({ createdAt: "2026-09-15T01:00:00.000Z" }, null)).toBeNull();
    expect(compareBackupTime({ createdAt: "坏值" }, { createdAt: "2026-09-15T01:00:00.000Z" })).toBeNull();
  });

  it("formatSyncRow：字段与顺序固定（时间 · 类型 · 标签 · 设备 · 统计 · 大小），缺项不省略", () => {
    const row = formatSyncRow({
      createdAt: "2026-09-15T02:02:20.573Z",
      kind: "auto",
      device: "主机电脑",
      stats: { characters: 2, settings: 36, chapters: 8 },
      size: 55296,
    }, "novel");
    expect(row).toMatch(/^09-15 \d{2}:\d{2}:\d{2} · 自动 · 主机电脑 · 人物2 · 设定36 · 章8 · /);
    const withName = formatSyncRow({
      createdAt: "2026-09-15T02:02:20.573Z",
      kind: "manual",
      name: "定稿",
      device: "主机电脑",
      stats: { characters: 2, settings: 36, chapters: 8 },
      size: 1024,
    }, "novel");
    expect(withName).toContain("· 手动 · 定稿 · 主机电脑 · 人物2 · 设定36 · 章8 · ");
  });

  it("formatSyncRow：练习区即使存量旧名带全零统计段，也到设备为止", () => {
    const row = formatSyncRow(
      {
        createdAt: "2026-09-15T02:02:20.573Z",
        kind: "manual",
        device: "主机电脑",
        stats: { characters: 0, settings: 0, chapters: 0 },
        size: 1024,
      },
      "practice",
    );
    expect(row).toMatch(/^09-15 \d{2}:\d{2}:\d{2} · 手动 · 主机电脑 · 1 KB$/);
    expect(row).not.toContain("人物");
  });
});
