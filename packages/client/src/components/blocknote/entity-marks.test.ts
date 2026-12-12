import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./entity-marks.ts", import.meta.url), "utf8");

describe("entity marks 装饰层（源码口径）", () => {
  it("Decoration.inline + data-entity-id；不写文档", () => {
    expect(source).toContain("Decoration.inline(");
    expect(source).toContain('"data-entity-id": id');
    expect(source).toContain('closest?.("[data-entity-id]")');
    expect(source).not.toContain("tr.insertText");
    expect(source).not.toContain("tr.replaceWith");
  });

  it("匹配走 shared findEntityMatches；只挂 hover，不抢点击", () => {
    expect(source).toContain("findEntityMatches");
    expect(source).toContain("handleDOMEvents");
    expect(source).toContain("emit(null)");
    expect(source).not.toContain("handleClickOn");
  });
});
