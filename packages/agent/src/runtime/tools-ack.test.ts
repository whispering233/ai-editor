import { describe, expect, it } from "vitest";
import { Type } from "@earendil-works/pi-ai";
import { TOOL_PERMISSION } from "@whispering233/ai-editor-shared";
import { registerTool, type ToolContext } from "@whispering233/ai-editor-tools";
import { createCustomTools } from "./tools.js";

function stubContext(overrides: Partial<ToolContext> = {}): ToolContext {
  return { db: {} as ToolContext["db"], outlineDir: "/nonexistent-project", projectId: "proj-tools-ack", ...overrides };
}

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
    expect(text).not.toContain("破城");
    expect(text).not.toContain("dc-1");
    expect(result.details).toEqual(DETAILS_PAYLOAD);
  });
});

describe("deductionExclusive 门控", () => {
  it("普通聊天装配（无 ToolContext.deduction）不注册 submit_deduction_round", () => {
    const names = createCustomTools({ toolContext: stubContext(), kind: "novel" }).map((tool) => tool.name);
    expect(names).not.toContain("submit_deduction_round");
    expect(names).toContain("get_outline");
    expect(names).toContain("propose_create_entity");
  });

describe("annotationExclusive 门控", () => {
  it("普通聊天装配（无 ToolContext.annotationReview）不注册 submit_annotations", () => {
    const names = createCustomTools({ toolContext: stubContext(), kind: "novel" }).map((tool) => tool.name);
    expect(names).not.toContain("submit_annotations");
    expect(names).toContain("get_chapter_text");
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