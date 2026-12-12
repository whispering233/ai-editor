import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { ToolContext } from "@whispering233/ai-editor-tools";
import { fauxModelEnv, tempDir } from "../test-support/index.js";
import { toSseFrame, type SseFrame } from "./events.js";
import { createProjectRuntime, type ProjectRuntime } from "./project-runtime.js";
import { createProposalStore } from "./proposals.js";

const PROJECT_ID = "proj-k3-flow";
function writeOutline(projectRoot: string): void {
  writeFileSync(
    join(projectRoot, "outline.json"),
    JSON.stringify({ id: "root", type: "root", schema_version: 1, children: [] }),
  );
}

describe("提案链路（模型工具调用 → 仓 + SSE）", () => {
  it("propose_outline_node：提案入仓，SSE frame 的 details 携带载荷，三处同一 proposal_id", async () => {
    const env = await fauxModelEnv();
    const projectRoot = tempDir("ai-editor-k3-flow-");
    const agentDir = tempDir("ai-editor-k3-agentdir-");
    writeOutline(projectRoot);

    const store = createProposalStore();
    const toolContext: ToolContext = {
      db: {} as ToolContext["db"],
      outlineDir: projectRoot,
      projectId: PROJECT_ID,
    };
    const runtime: ProjectRuntime = await createProjectRuntime({
      projectRoot,
      kind: "novel",
      agentDir,
      toolContext,
      modelRuntime: env.modelRuntime,
      model: env.model,
      proposalStore: store,
    });

    try {
      env.faux.setResponses([
        fauxAssistantMessage([fauxToolCall("propose_outline_node", { type: "volume", title: "第一卷" })]),
        fauxAssistantMessage("提案已发出，等你确认。"),
      ]);

      const frames: SseFrame[] = [];
      runtime.session.subscribe((event) => {
        const frame = toSseFrame(event, { getContextUsage: () => runtime.session.getContextUsage() });
        if (frame !== null) frames.push(frame);
      });

      await runtime.session.prompt("帮我加一章");

      const toolEnd = frames.find(
        (frame) => frame.event === "tool_execution_end" && frame.data.toolName === "propose_outline_node",
      );
      expect(toolEnd).toBeDefined();
      const payload = (toolEnd?.data as { result: { details: { proposal_id: string; type: string; preview: unknown } } })
        .result.details;
      expect(payload.type).toBe("propose_outline_node");
      expect(payload.proposal_id.startsWith("prop_")).toBe(true);
      expect(payload.preview).toMatchObject({ type: "propose_outline_node" });

      const content = (toolEnd?.data as { result: { content: Array<{ type: string; text?: string }> } }).result.content;
      const text = content.map((block) => (block.type === "text" ? (block.text ?? "") : "")).join("");
      expect(text).toContain(payload.proposal_id);
      expect(text).not.toContain("args");

      const stored = store.get(payload.proposal_id, PROJECT_ID);
      expect(stored).not.toBeNull();
      expect(stored?.args).toEqual({ type: "volume", title: "第一卷" });
      expect(store.get(payload.proposal_id, "proj-other")).toBeNull();

      expect(frames.map((frame) => frame.event)).toContain("agent_end");
      for (const frame of frames) {
        expect(JSON.stringify(frame)).not.toContain("\"partial\"");
      }
    } finally {
      runtime.dispose();
    }
  });
});
