// 观察面工具家族（家族 ≠ scope）与报告数值的单源守卫。
// 家族必须由既有清单派生——另立一张「工具名 → 家族」名单就是第二事实源，所以这里连源码一起钉。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  COMMON_TOOLS,
  DEDUCTION_TOOLS,
  EXECUTOR_TOOLS,
  PRACTICE_TOOLS,
  PROPOSAL_TOOLS,
  TOOL_FAMILIES,
  TOOL_FAMILY_LABELS,
  TOOL_NAMES,
  toolFamilyOf,
} from "./tool.js";
import {
  CONTEXT_REPORT_MAX_TURNS,
  CONTEXT_REPORT_PREVIEW_CHARS,
  CONTEXT_REPORT_TEXT_MAX_CHARS,
  CONTEXT_SESSION_TYPES,
  CONTEXT_SESSION_TYPE_LABELS,
  CONTEXT_TEXT_KINDS,
} from "./context-report.js";

const toolSource = readFileSync(fileURLToPath(new URL("./tool.ts", import.meta.url)), "utf8");

/** `toolFamilyOf` 的函数体（源码守卫只扫这一段） */
function toolFamilyOfBody(): string {
  const start = toolSource.indexOf("export function toolFamilyOf");
  expect(start).toBeGreaterThan(-1);
  return toolSource.slice(start);
}

describe("toolFamilyOf", () => {
  it("每个工具名都落到一个家族，且只有 other 收未知名", () => {
    for (const name of TOOL_NAMES) {
      const family = toolFamilyOf(name);
      expect(TOOL_FAMILIES, name).toContain(family);
    }
    expect(toolFamilyOf("no_such_tool")).toBe("other");
    expect(TOOL_NAMES.filter((name) => toolFamilyOf(name) === "other")).toEqual([]);
  });

  it("家族按清单归属（执行类不对模型暴露，但仍可判定）", () => {
    expect(toolFamilyOf("get_chapter_text")).toBe("query");
    expect(toolFamilyOf("analyze_consistency")).toBe("analysis");
    expect(toolFamilyOf("analyze_hook_health")).toBe("analysis");
    expect(toolFamilyOf("propose_add_relation")).toBe("proposal");
    expect(toolFamilyOf("create_entity")).toBe("executor");
    expect(toolFamilyOf("web_search")).toBe("common");
    expect(toolFamilyOf("submit_style_feedback")).toBe("practice");
    expect(toolFamilyOf("submit_deduction_round")).toBe("deduction");
  });

  it("清单两两不重叠（家族划分才成立）", () => {
    const lists = [PROPOSAL_TOOLS, EXECUTOR_TOOLS, COMMON_TOOLS, PRACTICE_TOOLS, DEDUCTION_TOOLS];
    for (let i = 0; i < lists.length; i += 1) {
      for (let j = i + 1; j < lists.length; j += 1) {
        const shared = (lists[i] as readonly string[]).filter((name) =>
          (lists[j] as readonly string[]).includes(name),
        );
        expect(shared).toEqual([]);
      }
    }
  });

  it("每个家族都有中文标签", () => {
    expect(Object.keys(TOOL_FAMILY_LABELS).sort()).toEqual([...TOOL_FAMILIES].sort());
  });

  it("源码守卫：函数体不得内联工具名字面量（只能引用清单常量）", () => {
    const body = toolFamilyOfBody();
    const inlined = TOOL_NAMES.filter((name) => body.includes(`"${name}"`));
    expect(inlined).toEqual([]);
  });
});

describe("报告数值", () => {
  it("上限的关系（预览 < 全文；轮数上限为正）", () => {
    expect(CONTEXT_REPORT_PREVIEW_CHARS).toBeGreaterThan(0);
    expect(CONTEXT_REPORT_TEXT_MAX_CHARS).toBeGreaterThan(CONTEXT_REPORT_PREVIEW_CHARS);
    expect(CONTEXT_REPORT_MAX_TURNS).toBeGreaterThan(0);
  });

  it("会话类型与全文种类都有标签 / 已被列全", () => {
    expect(Object.keys(CONTEXT_SESSION_TYPE_LABELS).sort()).toEqual([...CONTEXT_SESSION_TYPES].sort());
    expect([...CONTEXT_TEXT_KINDS]).toEqual(["section", "tool", "turn", "summary"]);
  });
});
