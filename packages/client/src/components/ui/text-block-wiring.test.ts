import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./text-block.tsx", import.meta.url), "utf8");

describe("TextBlock 接线", () => {
  it("复制把整串 `text` 交给调用点（不是逐行拼接）", () => {
    expect(source).toContain("onClick={() => onCopy(text)}");
    expect(source).not.toContain("lines.join");
  });

  it("换行开关驱动类：`wrap ? \"whitespace-pre-wrap\" : \"whitespace-pre\"`，且受 `defaultWrap` 控制", () => {
    expect(source).toContain('wrap ? "whitespace-pre-wrap" : "whitespace-pre"');
    expect(source).toContain("useState(defaultWrap)");
    expect(source).toContain("onChange={setWrap}");
  });

  it("换行态下不出现横向滚动：`pre-wrap` 不拆长英文串，必须补 `break-words`", () => {
    expect(source).toContain("break-words");
  });

  it("行号不进无障碍树（`aria-hidden`），且按逻辑行切分", () => {
    expect(source).toContain("<span aria-hidden");
    expect(source).toContain('text.split("\\n")');
  });

  it("组件不认识 markdown / diff / JSON（折叠与渲染都在调用点，见 DESIGN.md §Rejected）", () => {
    for (const forbidden of ["x-markdown", "prompt-diff", "JSON.parse"]) {
      expect(source).not.toContain(forbidden);
    }
  });
});