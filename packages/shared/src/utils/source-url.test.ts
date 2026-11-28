// 来源归一测试（口径见 docs/api/30-api-entity.md「来源判重」）。
// 覆盖：尾斜杠（含根路径 `https://a.com/` 不被剥成协议）/ `#fragment`（含斜杠在片段之前）/
// 前后空白 / 非字符串入参 / 空串。
import { describe, expect, it } from "vitest";
import { normalizeSourceUrl } from "./source-url.js";

describe("normalizeSourceUrl（来源归一）", () => {
  it("去尾斜杠；根路径 `https://a.com/` 只剥路径斜杠，不伤协议分隔符", () => {
    expect(normalizeSourceUrl("https://a.com/x/")).toBe("https://a.com/x");
    expect(normalizeSourceUrl("https://a.com/x///")).toBe("https://a.com/x");
    expect(normalizeSourceUrl("https://a.com/")).toBe("https://a.com");
    // 只剥「路径末尾」的斜杠：剥空后会变成 `https:` 的输入不剥
    expect(normalizeSourceUrl("https://")).toBe("https://");
  });

  it("去 `#fragment`；`/x/#c` 与 `/x` 归一后相等（顺序固定：先剥片段再去尾斜杠）", () => {
    expect(normalizeSourceUrl("https://a.com/x#c")).toBe("https://a.com/x");
    expect(normalizeSourceUrl("https://a.com/x/#c")).toBe(normalizeSourceUrl("https://a.com/x"));
    expect(normalizeSourceUrl("https://a.com/x/#c")).toBe("https://a.com/x");
    expect(normalizeSourceUrl("#只有片段")).toBe("");
  });

  it("去前后空白", () => {
    expect(normalizeSourceUrl("  https://a.com/x \n")).toBe("https://a.com/x");
    expect(normalizeSourceUrl(" https://a.com/x/ ")).toBe("https://a.com/x");
  });

  it("不归一协议、不剥查询串（只有尾斜杠与片段被收走）", () => {
    expect(normalizeSourceUrl("http://a.com/x")).toBe("http://a.com/x");
    expect(normalizeSourceUrl("https://a.com/x?utm_source=feed")).toBe("https://a.com/x?utm_source=feed");
  });

  it("非字符串 / 空串 / 纯空白 → 空串（= 无来源）", () => {
    for (const input of [undefined, null, 42, true, {}, [], Symbol("url")]) {
      expect(normalizeSourceUrl(input), String(input)).toBe("");
    }
    expect(normalizeSourceUrl("")).toBe("");
    expect(normalizeSourceUrl("   ")).toBe("");
    expect(normalizeSourceUrl("\t\n")).toBe("");
  });
});