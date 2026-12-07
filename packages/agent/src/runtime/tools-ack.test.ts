// 工具返回信封（`ToolAckResult`）与推演会话门控的适配层测试
//
// 两件事都在 `runtime/tools.ts`：
// - **信封拆分**：tools 包返回 `{ ack, details }` 时，content 只取 ack（details 不进模型上下文），
//   details 原样给前端——契约写在 tools 包的 `ToolAckResult` 注释里，拆分责任在适配层
//   （`run` 只有一个返回值，tools 层拆不开）
// - **门控**：`deductionExclusive` 工具只在 `ToolContext.deduction` 注入时装配
//   （普通聊天里 `submit_deduction_round` 根本不存在，见 docs/design/70-deduction.md §3.2）；
//   推演会话还必须同时给 `purpose: "deduction"`（两者不一致即装配错误，见 `deduction-runtime.test.ts`）
// - **轮次门控**：`annotationExclusive` 工具只在 `ToolContext.annotationReview` 注入时装配
//   （同一聊天会话的追问轮没有该上下文 ⇒ `submit_annotations` 不在工具面里，
//   见 docs/design/95-annotations.md §3.2）
//
// 信封用注册表里的合成工具测（真实提交工具要真 db，而 agent 包不依赖 db）；
// 门控用注册表里的真实工具测，不 mock。

import { describe, expect, it } from "vitest";
import { Type } from "@earendil-works/pi-ai";
import { TOOL_PERMISSION } from "@whispering233/ai-editor-shared";
import { registerTool, type ToolContext } from "@whispering233/ai-editor-tools";
import { createCustomTools } from "./tools.js";

function stubContext(overrides: Partial<ToolContext> = {}): ToolContext {
  return { db: {} as ToolContext["db"], outlineDir: "/nonexistent-project", projectId: "proj-tools-ack", ...overrides };
}

/** 合成信封工具（唯一名字，注册在本测试文件自己的模块图里） */
const ACK_TEXT = "已提交 3 条候选（第 1 轮），候选正文已随工具结果下发";
const DETAILS_PAYLOAD = {
  round_id: "dr-1",
  candidates: [{ id: "dc-1", ord: 0, label: "正面强攻", chapters: [{ ord: 0, title: "破城", summary: "" }] }],
};
registerTool({
  name: "test_ack_envelope",
  description: "测试用：返回 ack + details 信封",
  parameters: Type.Object({}, { additionalProperties: false }),
  permission: TOOL_PERMISSION.AUTO,
  scope: "common",
  run: () => ({ ack: ACK_TEXT, details: DETAILS_PAYLOAD }),
});

describe("工具返回信封（ToolAckResult）", () => {
  it("content 只取 ack（不含 details 正文），details 原样下发", async () => {
    const tool = createCustomTools({ toolContext: stubContext(), kind: "novel" }).find(
      (candidate) => candidate.name === "test_ack_envelope",
    );
    const result = await tool!.execute("call-ack", {} as never, undefined, undefined, {} as never);
    const text = result.content.map((block) => (block.type === "text" ? block.text : "")).join("");

    expect(text).toBe(ACK_TEXT);
    expect(text).not.toContain("破城"); // 候选正文不得回灌模型上下文
    expect(text).not.toContain("dc-1");
    expect(result.details).toEqual(DETAILS_PAYLOAD);
  });
});

describe("deductionExclusive 门控", () => {
  it("普通聊天装配（无 ToolContext.deduction）不注册 submit_deduction_round", () => {
    const names = createCustomTools({ toolContext: stubContext(), kind: "novel" }).map((tool) => tool.name);
    expect(names).not.toContain("submit_deduction_round");
    // 别的小说工具不受影响（收窄只针对标了 deductionExclusive 的那一个）
    expect(names).toContain("get_outline");
    expect(names).toContain("propose_create_entity");
  });

describe("annotationExclusive 门控", () => {
  it("普通聊天装配（无 ToolContext.annotationReview）不注册 submit_annotations", () => {
    const names = createCustomTools({ toolContext: stubContext(), kind: "novel" }).map((tool) => tool.name);
    expect(names).not.toContain("submit_annotations");
    expect(names).toContain("get_chapter_text"); // 别的小说工具不受影响
  });

  it("审稿那一轮（注入 ToolContext.annotationReview）注册 submit_annotations", () => {
    const names = createCustomTools({
      toolContext: stubContext({ annotationReview: { chapterId: "ch-1", chapterText: "正文" } }),
      kind: "novel",
    }).map((tool) => tool.name);
    expect(names).toContain("submit_annotations");
  });

  it("练习工作区即使注入了 annotationReview 也不装配（scope 仍是 novel）", () => {
    const names = createCustomTools({
      toolContext: stubContext({ annotationReview: { chapterId: "ch-1", chapterText: "正文" } }),
      kind: "practice",
    }).map((tool) => tool.name);
    expect(names).not.toContain("submit_annotations");
  });
});

  it("推演装配（purpose = deduction + 注入 ToolContext.deduction）注册 submit_deduction_round", () => {
    const names = createCustomTools({
      toolContext: stubContext({
        deduction: { sessionId: "dd-1", params: { chapter_count: 2, labels: [null, null, null] } },
      }),
      kind: "novel",
      purpose: "deduction",
    }).map((tool) => tool.name);
    expect(names).toContain("submit_deduction_round");
  });
});