// 三段占比 / 显示名 / 千分位的展示派生（口径见 docs/ui/DESIGN.md `context-inspector`）
import { describe, expect, it } from "vitest";
import type { ContextReport } from "@whispering233/ai-editor-shared";
import {
  contextSessionKey,
  firstContextSessionKey,
  formatChars,
  formatMonthDayHourMinute,
  layerPercentOf,
  layerShares,
  prettyContextText,
  prettyToolText,
  prettyTurnText,
  sessionLabel,
  sortToolsByChars,
  splitContextSessionKey,
} from "./context-report";

function report(chars: { system: number; tools: number; messages: number }): ContextReport {
  const total = chars.system + chars.tools + chars.messages;
  return {
    session: {
      id: "s1",
      type: "chat",
      model: null,
      thinkingLevel: "off",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      entries: 0,
    },
    totals: { chars: total, images: 0, turns: 0, messages: 0, leading: { chars: 0, messages: 0 } },
    compactions: [],
    system: { available: true, chars: chars.system, sections: [] },
    tools: { chars: chars.tools, families: [], items: [] },
    turns: [],
    turnsOmitted: 0,
  };
}

describe("layerShares", () => {
  it("三段字数与占比；占比之和恒 = 100", () => {
    const shares = layerShares(report({ system: 900, tools: 18_000, messages: 100 }));
    expect(shares.map((share) => share.key)).toEqual(["system", "tools", "messages"]);
    expect(shares.map((share) => share.chars)).toEqual([900, 18_000, 100]);
    expect(shares.reduce((sum, share) => sum + share.percent, 0)).toBe(100);
    // 工具声明是大头（实测 20 倍于提示词）
    expect(shares[1]!.percent).toBeGreaterThan(shares[0]!.percent);
  });

  it("历史消息段 = 总量 − 系统 − 工具（含 leading，不会少算前缀）", () => {
    const data = report({ system: 10, tools: 10, messages: 0 });
    data.totals = { ...data.totals, chars: 10 + 10 + 40, leading: { chars: 40, messages: 1 } };
    const shares = layerShares(data);
    expect(shares[2]!.chars).toBe(40);
  });

  it("总量为 0：不除零，全 0%", () => {
    const shares = layerShares(report({ system: 0, tools: 0, messages: 0 }));
    expect(shares.map((share) => share.percent)).toEqual([0, 0, 0]);
  });
});

describe("formatChars", () => {
  it("千分位是确定性实现（不依赖 ICU）", () => {
    expect(formatChars(0)).toBe("0");
    expect(formatChars(999)).toBe("999");
    expect(formatChars(1_234)).toBe("1,234");
    expect(formatChars(18_645)).toBe("18,645");
    expect(formatChars(-5)).toBe("0");
  });
});

describe("sessionLabel", () => {
  it("推演会话没有名字 → 派生「推演 · MM-DD HH:mm」", () => {
    const label = sessionLabel("deduction", {
      lastMessage: "推演轮",
      updatedAt: "2026-12-03T09:05:00.000Z",
    });
    expect(label).toMatch(/^推演 · \d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it("聊天会话：有名字用名字，否则用末条消息，都空则「未命名会话」", () => {
    expect(sessionLabel("chat", { name: "取名", lastMessage: "x", updatedAt: "2026-12-03T00:00:00Z" })).toBe("取名");
    expect(sessionLabel("chat", { lastMessage: "末条可见", updatedAt: "2026-12-03T00:00:00Z" })).toBe("末条可见");
    expect(sessionLabel("chat", { lastMessage: "  ", updatedAt: "2026-12-03T00:00:00Z" })).toBe("未命名会话");
  });
});

describe("formatMonthDayHourMinute", () => {
  it("两位补零；坏日期原样回显", () => {
    expect(formatMonthDayHourMinute("2026-01-02T03:04:00.000Z")).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(formatMonthDayHourMinute("not-a-date")).toBe("not-a-date");
  });
});

describe("会话清单的 key（类型集合必须从 shared 派生）", () => {
  it("补全会话也能解析——手写 chat|deduction 曾让它返回 null", () => {
    expect(splitContextSessionKey("completion:abc-123")).toEqual({ type: "completion", id: "abc-123" });
    expect(splitContextSessionKey("deduction:x")).toEqual({ type: "deduction", id: "x" });
    expect(splitContextSessionKey("chat:y")).toEqual({ type: "chat", id: "y" });
  });

  it("坏值一律 null（不猜类型、不吞冒号）", () => {
    expect(splitContextSessionKey("unknown:1")).toBeNull();
    expect(splitContextSessionKey("chat:")).toBeNull();
    expect(splitContextSessionKey(":1")).toBeNull();
    expect(splitContextSessionKey("nocolon")).toBeNull();
  });

  it("key 往返", () => {
    const key = contextSessionKey("completion", "id-1");
    expect(key).toBe("completion:id-1");
    expect(splitContextSessionKey(key)).toEqual({ type: "completion", id: "id-1" });
  });
});

describe("默认选中", () => {
  const empty = { chat: [], deduction: [], completion: [] };

  it("按 shared 声明的类型顺序取第一个非空组", () => {
    expect(firstContextSessionKey({ ...empty, chat: [{ id: "c1" }] })).toBe("chat:c1");
    expect(firstContextSessionKey({ ...empty, deduction: [{ id: "d1" }] })).toBe("deduction:d1");
    expect(firstContextSessionKey({ ...empty, completion: [{ id: "p1" }] })).toBe("completion:p1");
  });

  it("全空 → null（页面走空态，不瞎选）", () => {
    expect(firstContextSessionKey(empty)).toBeNull();
  });
});

describe("本层占比（layerPercentOf）", () => {
  it("分母是各自那一层；四舍五入到整数", () => {
    expect(layerPercentOf(600, 900)).toBe(67);
    expect(layerPercentOf(900, 900)).toBe(100);
    expect(layerPercentOf(0, 900)).toBe(0);
  });

  it("分母为 0 → 0（不是 NaN，空会话也要能渲染）", () => {
    expect(layerPercentOf(123, 0)).toBe(0);
    expect(layerPercentOf(0, 0)).toBe(0);
  });

  it("负数按 0 处理（脏数据不产生负百分号）", () => {
    expect(layerPercentOf(-5, 100)).toBe(0);
  });
});

describe("工具行排序（sortToolsByChars）", () => {
  it("按字数降序，同值按名称码元序（不用 localeCompare）", () => {
    const sorted = sortToolsByChars([
      { name: "b", chars: 10 },
      { name: "a", chars: 10 },
      { name: "c", chars: 30 },
    ]);
    expect(sorted.map((item) => item.name)).toEqual(["c", "a", "b"]);
  });

  it("不改原数组（页面按家族过滤后排序，不影响报告本身）", () => {
    const items = [{ name: "b", chars: 1 }, { name: "a", chars: 9 }];
    sortToolsByChars(items);
    expect(items.map((item) => item.name)).toEqual(["b", "a"]);
  });
});

describe("JSON 美化（只在展示层）", () => {
  it("工具全文：说明 + 空行 + 紧凑 JSON → 尾部 JSON 缩进", () => {
    const pretty = prettyToolText('读章节正文\n\n{"type":"object","properties":{"offset":{"type":"number"}}}');
    expect(pretty.startsWith("读章节正文\n\n{\n  \"type\": \"object\"")).toBe(true);
    expect(pretty).toContain('\n    "offset"');
  });

  it("说明里恰好有 `\n\n{` 时仍能找对分割点（从最后一个分隔符往前试）", () => {
    const text = '示例不要照抄：\n\n{} 只是占位\n\n{"type":"object"}';
    const pretty = prettyToolText(text);
    expect(pretty).toContain("{} 只是占位");
    expect(pretty).toContain('\n  "type": "object"');
  });

  it("JSON 解析失败 / 尾段不是对象 → 原样返回（截断与坏数据都不猜）", () => {
    const broken = '说明\n\n{"type":"object","properties":{';
    expect(prettyToolText(broken)).toBe(broken);
    const scalar = "说明\n\n[1,2,3]";
    expect(prettyToolText(scalar)).toBe(scalar);
    expect(prettyToolText("没有 JSON 的纯说明")).toBe("没有 JSON 的纯说明");
  });

  it("轮次：`[调用 <name>] {…}` 行转成两行（标记 + 缩进 JSON），其它行不动", () => {
    const text = 'user\n你好\n[调用 get_chapter_text] {"offset":0}';
    const pretty = prettyTurnText(text);
    expect(pretty).toContain("[调用 get_chapter_text]\n{\n  \"offset\": 0\n}");
    expect(pretty).toContain("你好");
  });

  it("轮次里解析不了的行保持原样（不整段降级）", () => {
    const text = '[调用 broken] {not json}\n[调用 ok] {"a":1}';
    const pretty = prettyTurnText(text);
    expect(pretty).toContain("[调用 broken] {not json}");
    expect(pretty).toContain('"a": 1');
  });

  it("按 kind 派发：section / summary 是纯文本，不动", () => {
    expect(prettyContextText("section", 'a\n\n{"x":1}')).toBe('a\n\n{"x":1}');
    expect(prettyContextText("summary", 'a\n\n{"x":1}')).toBe('a\n\n{"x":1}');
    expect(prettyContextText("tool", 'a\n\n{"x":1}')).toContain('\n  "x": 1');
  });
});
