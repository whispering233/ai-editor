import { describe, expect, it } from "vitest";
import { collapseDiff, diffStats, diffTextRows, type DiffRow } from "./text-diff";

const kinds = (rows: readonly DiffRow[]): string => rows.map((row) => row.type).join(",");

const changedText = (row: DiffRow): string =>
  row.segments.filter((segment) => segment.changed).map((segment) => segment.text).join("");

describe("diffTextRows · 行级差异", () => {
  it("两段相同 → 全是 same，没有增删", () => {
    const rows = diffTextRows("第一行\n第二行", "第一行\n第二行");
    expect(kinds(rows)).toBe("same,same");
    expect(diffStats(rows)).toEqual({ added: 0, removed: 0, same: 2 });
  });

  it("末尾新增一行 → 一个 add（行序保持先删后增）", () => {
    const rows = diffTextRows("甲", "甲\n乙");
    expect(kinds(rows)).toBe("same,add");
    expect(rows[1]!.text).toBe("乙");
  });

  it("删除一行 → 一个 del", () => {
    const rows = diffTextRows("甲\n乙", "甲");
    expect(kinds(rows)).toBe("same,del");
    expect(rows[1]!.text).toBe("乙");
  });

  it("空内置 → 全文都是 add（首次自定义的真实形态）", () => {
    const rows = diffTextRows("", "甲\n乙");
    expect(kinds(rows)).toBe("add,add");
    for (const row of rows) expect(row.segments).toEqual([]);
  });
});

describe("diffTextRows · 字符级分段", () => {
  it("改一行中间几个字：删除行与新增行配对，只有改动的字符被标出来", () => {
    const builtin = "5. 只依据注入的事实：光标前正文与章摘要。";
    const custom = "5. 只依据注入的事实：光标前正文与章摘要，外加实体名录。";
    const rows = diffTextRows(builtin, custom);
    expect(kinds(rows)).toBe("del,add");
    const [removed, added] = rows;
    expect(changedText(added!)).toContain("外加实体名录");
    expect(removed!.segments.some((segment) => !segment.changed && segment.text.includes("只依据注入的事实"))).toBe(true);
    expect(changedText(removed!)).toBe("");
  });

  it("删除块比新增块长时，多出来的删除行没有配对分段（不猜）", () => {
    const rows = diffTextRows("甲\n乙\n丙", "甲\n丙X");
    expect(kinds(rows)).toBe("same,del,del,add");
    expect(rows[1]!.segments.length).toBeGreaterThan(0);
    expect(rows[2]!.segments).toEqual([]);
  });

  it("`same` 行不带分段（整行未变，不需要端点标记）", () => {
    const rows = diffTextRows("甲\n乙", "甲\n丙");
    expect(rows[0]!.segments).toEqual([]);
  });
});

describe("collapseDiff · 未变段折叠", () => {
  const same = (text: string): DiffRow => ({ type: "same", text, segments: [] });
  const add = (text: string): DiffRow => ({ type: "add", text, segments: [] });

  it("连续未变行超过 2×context+1 时只留首尾各 context 行，中间给 gap", () => {
    const rows = [add("改"), ...Array.from({ length: 5 }, (_, index) => same(`未变${index}`)), add("再改")];
    const items = collapseDiff(rows, 1);
    expect(items.map((item) => (item.type === "gap" ? `gap:${item.count}` : item.row.type)).join(",")).toBe(
      "add,same,gap:3,same,add",
    );
  });

  it("未变段不长于 2×context+1 时不折叠（短上下文留着更好读）", () => {
    const rows = [add("改"), same("未变1"), same("未变2"), same("未变3"), add("再改")];
    const items = collapseDiff(rows, 1);
    expect(items.every((item) => item.type === "row")).toBe(true);
    expect(items).toHaveLength(5);
  });

  it("整份都是未变行（与内置一致）：全留下、不出 gap", () => {
    const rows = [same("甲"), same("乙")];
    expect(collapseDiff(rows, 1).every((item) => item.type === "row")).toBe(true);
  });
});