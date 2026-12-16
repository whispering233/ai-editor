import { describe, expect, it } from "vitest";
import { localDateKey } from "./local-date.js";

describe("localDateKey", () => {
  it.each<[string, Array<[Date, string]>]>([
    ["本地 00:00 前后（同一自然日的两端）", [[new Date(2026, 0, 5, 0, 0, 0), "2026-01-05"], [new Date(2026, 0, 4, 23, 59, 59), "2026-01-04"]]],
    ["跨月边界", [[new Date(2026, 0, 31, 23, 59, 59), "2026-01-31"], [new Date(2026, 1, 1, 0, 0, 0), "2026-02-01"]]],
    ["跨年边界", [[new Date(2025, 11, 31, 23, 59, 59), "2025-12-31"], [new Date(2026, 0, 1, 0, 0, 0), "2026-01-01"]]],
    ["单数字月 / 日补零", [[new Date(2026, 8, 7, 12, 0, 0), "2026-09-07"]]],
  ])("%s", (_title, cases) => {
    for (const [date, expected] of cases) expect(localDateKey(date)).toBe(expected);
  });

  it("缺省参数 = 当前时刻的本地日（与本地 getter 同源，不是 UTC 日期）", () => {
    const now = new Date();
    const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    expect(localDateKey()).toBe(expected);
    expect(localDateKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});