// 上下文组成报告的纯函数测试（不碰磁盘：会话条目手工构造，口径逐条对照 docs/design/20-context.md §2.2）。
import { describe, expect, it } from "vitest";
import type { SessionEntry, SessionInfo } from "@earendil-works/pi-coding-agent";
import { CONTEXT_REPORT_PREVIEW_CHARS } from "@whispering233/ai-editor-shared";
import { buildContextReport, renderContextText } from "./context-report.js";

function info(id = "s1"): SessionInfo {
  return {
    path: `C:/p/sessions/${id}.jsonl`,
    id,
    cwd: "C:/p",
    created: new Date("2026-01-01T00:00:00.000Z"),
    modified: new Date("2026-01-02T00:00:00.000Z"),
    messageCount: 0,
    firstMessage: "",
  } as SessionInfo;
}

/** 会话条目链（parentId 串起来；buildSessionPath 按它走） */
class Chain {
  private last: string | null = null;
  private next = 0;
  readonly entries: SessionEntry[] = [];

  push(type: string, body: Record<string, unknown>): SessionEntry {
    this.next += 1;
    const id = `e${this.next}`;
    const entry = {
      type,
      id,
      parentId: this.last,
      timestamp: new Date(1_700_000_000_000 + this.next).toISOString(),
      ...body,
    } as unknown as SessionEntry;
    this.entries.push(entry);
    this.last = id;
    return entry;
  }

  message(message: unknown): SessionEntry {
    return this.push("message", { message });
  }

  system(sections: Record<string, string>, tools: unknown[] = []): SessionEntry {
    return this.message({ role: "system", content: "", sections, toolsAdded: tools, timestamp: 0 });
  }

  user(text: string): SessionEntry {
    return this.message({ role: "user", content: text, timestamp: 0 });
  }

  assistant(text: string, usage?: Record<string, number>): SessionEntry {
    return this.message({
      role: "assistant",
      content: [{ type: "text", text }],
      api: "openai",
      provider: "openai",
      model: "m",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 }, ...usage },
      stopReason: "stop",
      timestamp: 0,
    });
  }
}

const tool = (name: string, description: string): unknown => ({
  name,
  description,
  parameters: { type: "object", properties: {} },
});

function basicChain(): Chain {
  const chain = new Chain();
  chain.system(
    { preamble: "内核提示词", project_context: "<project_instructions>\n规则\n</project_instructions>" },
    [tool("get_chapter_text", "读章正文"), tool("web_search", "联网检索")],
  );
  chain.user("第一轮的问题");
  chain.message({
    role: "assistant",
    content: [
      { type: "text", text: "第一轮的回答" },
      { type: "toolCall", id: "c1", name: "get_chapter_text", arguments: { offset: 0 } },
    ],
    api: "openai",
    provider: "openai",
    model: "m",
    usage: { input: 100, output: 0, cacheRead: 900, cacheWrite: 50, totalTokens: 1050, cost: { total: 0 } },
    stopReason: "stop",
    timestamp: 0,
  });
  chain.push("message", {
    message: { role: "toolResult", toolCallId: "c1", toolName: "get_chapter_text", content: [{ type: "text", text: "正文内容" }], isError: false, timestamp: 0 },
  });
  chain.user("第二轮的问题");
  chain.assistant("第二轮的回答");
  return chain;
}

describe("buildContextReport", () => {
  it("三层字符数：系统段 + 工具声明 + 消息（含工具结果）", () => {
    const chain = basicChain();
    const report = buildContextReport({ type: "chat", info: info(), entries: chain.entries });

    const preamble = "内核提示词";
    const projectContext = "<project_instructions>\n规则\n</project_instructions>";
    expect(report.system.available).toBe(true);
    expect(report.system.sections.map((section) => section.name)).toEqual(["preamble", "project_context"]);
    expect(report.system.sections[0]!.label).toBe("内核提示词");
    expect(report.system.chars).toBe(preamble.length + projectContext.length);

    expect(report.tools.items.map((item) => item.name)).toEqual(["get_chapter_text", "web_search"]);
    expect(report.tools.items[0]!.family).toBe("query");
    expect(report.tools.items[1]!.family).toBe("common");
    expect(report.tools.families.map((family) => family.family)).toEqual(["query", "common"]);

    // 消息层：两条 user + 两条 assistant + 一条工具结果
    expect(report.totals.messages).toBe(5);
    expect(report.totals.chars).toBe(
      report.system.chars + report.tools.chars + report.totals.leading.chars +
        report.turns.reduce((sum, turn) => sum + turn.chars, 0),
    );
  });

  it("按轮聚合：轮从 1 起、工具结果与工具名归本轮，桶之和 = 轮字符数", () => {
    const chain = basicChain();
    const report = buildContextReport({ type: "chat", info: info(), entries: chain.entries });

    expect(report.totals.turns).toBe(2);
    expect(report.turns.map((turn) => turn.index)).toEqual([1, 2]);
    expect(report.turns[0]!.entryId).toBe("e2"); // 首轮 user 条目
    expect(report.turns[0]!.toolNames).toEqual(["get_chapter_text"]);
    expect(report.turns[0]!.user).toBe("第一轮的问题".length);
    // assistant 桶 = 正文 + toolCall 参数（`JSON.stringify(arguments)`），与文档口径一致
    expect(report.turns[0]!.assistant).toBe("第一轮的回答".length + JSON.stringify({ offset: 0 }).length);
    expect(report.turns[0]!.toolResult).toBe("正文内容".length);
    for (const turn of report.turns) {
      expect(turn.chars).toBe(turn.user + turn.assistant + turn.toolResult + turn.thinking + turn.other);
    }
    expect(report.turns[0]!.preview).toBe("第一轮的问题");
  });

  it("lastRequest：真实 token = input + cacheRead + cacheWrite（不含 output），trailing 按投影算", () => {
    const chain = basicChain();
    const report = buildContextReport({ type: "chat", info: info(), entries: chain.entries });
    // 第一条 assistant 带 usage；其后还有工具结果 + 一轮对话
    expect(report.lastRequest).toEqual({
      tokens: 1050,
      input: 100,
      cacheRead: 900,
      cacheWrite: 50,
      trailingMessages: 3,
    });
  });

  it("图片计张数、不计字符", () => {
    const chain = new Chain();
    chain.system({ preamble: "P" }, []);
    chain.message({ role: "user", content: [{ type: "text", text: "看图" }, { type: "image", data: "AAA", mimeType: "image/png" }], timestamp: 0 });
    const report = buildContextReport({ type: "chat", info: info(), entries: chain.entries });
    expect(report.totals.images).toBe(1);
    expect(report.turns[0]!.chars).toBe("看图".length);
  });

  it("压缩会话：只算压缩后；压缩前条目与旧轮不出现在报告里", () => {
    const chain = new Chain();
    chain.system({ preamble: "P" }, []);
    chain.user("旧问题");
    chain.assistant("旧回答");
    chain.push("compaction", {
      summary: "摘要",
      firstKeptEntryId: "e5",
      tokensBefore: 99_000,
      systemMessage: { role: "system", content: "", sections: { preamble: "P" }, toolsAdded: [], timestamp: 0 },
    });
    chain.user("新问题");
    chain.assistant("新回答");

    const report = buildContextReport({ type: "chat", info: info(), entries: chain.entries });
    expect(report.compactions).toEqual([{ entryId: "e4", tokensBefore: 99_000, summaryChars: "摘要".length }]);
    expect(report.turns.map((turn) => turn.preview)).toEqual(["新问题"]);
    // 压缩摘要不是 user 消息 ⇒ 进 leading
    expect(report.totals.leading.messages).toBe(1);
    expect(report.system.available).toBe(true);
  });

  it("压缩条目没有 systemMessage（旧格式）：system.available = false，不是 0 字的「空」", () => {
    const chain = new Chain();
    chain.user("问题");
    chain.assistant("回答");
    chain.push("compaction", { summary: "摘要", firstKeptEntryId: "e1", tokensBefore: 1000 });
    const report = buildContextReport({ type: "chat", info: info(), entries: chain.entries });
    expect(report.system.available).toBe(false);
    expect(report.system.sections).toEqual([]);
  });

  it("未知名段原样回显、null 段不出现", () => {
    const chain = new Chain();
    chain.message({ role: "system", content: "", sections: { preamble: "P", my_section: "X", gone: null }, timestamp: 0 });
    chain.user("问题");
    const report = buildContextReport({ type: "chat", info: info(), entries: chain.entries });
    expect(report.system.sections.map((section) => section.name)).toEqual(["preamble", "my_section"]);
    expect(report.system.sections[1]!.label).toBe("my_section");
  });

  it("usage 不在投影里（分支切换后残留）：lastRequest 整项省略", () => {
    const chain = new Chain();
    chain.system({ preamble: "P" }, []);
    chain.user("问题");
    const dropped = chain.assistant("被切换掉的分支", { input: 10, cacheRead: 0, cacheWrite: 0 });
    chain.user("另一条分支");
    // 把被丢弃的条目从投影里去掉：模拟「文件里有、当前路径没有」
    const entries = chain.entries.filter((entry) => entry.id !== dropped.id);
    const report = buildContextReport({ type: "chat", info: info(), entries });
    expect(report.lastRequest).toBeUndefined();
  });

  it("预览截断到 CONTEXT_REPORT_PREVIEW_CHARS", () => {
    const chain = new Chain();
    chain.system({ preamble: "X".repeat(CONTEXT_REPORT_PREVIEW_CHARS + 20) }, []);
    chain.user("问题");
    const report = buildContextReport({ type: "chat", info: info(), entries: chain.entries });
    expect(report.system.sections[0]!.chars).toBe(CONTEXT_REPORT_PREVIEW_CHARS + 20);
    expect(report.system.sections[0]!.preview.length).toBe(CONTEXT_REPORT_PREVIEW_CHARS + 1); // 结尾一个省略号
  });

  it("session 元信息来自投影与文件发现", () => {
    const chain = basicChain();
    const report = buildContextReport({ type: "deduction", info: info("abc"), entries: chain.entries });
    expect(report.session).toMatchObject({ id: "abc", type: "deduction", entries: chain.entries.length, thinkingLevel: "off" });
    expect(report.session.model).toBe("openai/m");
    expect(report.session.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("renderContextText", () => {
  it("section / tool / turn / summary 四种全文", () => {
    const chain = new Chain();
    chain.system({ preamble: "内核全文" }, [tool("get_chapter_text", "读章正文")]);
    chain.user("问题");
    chain.assistant("回答");
    const entries = chain.entries;

    expect(renderContextText(entries, { kind: "section", name: "preamble" })).toEqual({
      kind: "section",
      text: "内核全文",
      chars: 4,
      truncated: false,
    });
    const toolText = renderContextText(entries, { kind: "tool", name: "get_chapter_text" });
    expect(toolText?.text).toContain("读章正文");
    expect(toolText?.text).toContain('"type":"object"');

    const turnText = renderContextText(entries, { kind: "turn", key: "e2" });
    expect(turnText?.text).toContain("[user]");
    expect(turnText?.text).toContain("问题");
    expect(turnText?.text).toContain("[assistant]");
    expect(turnText?.text).toContain("回答");
  });

  it("压缩摘要全文", () => {
    const chain = new Chain();
    chain.user("问题");
    chain.push("compaction", { summary: "摘要正文", firstKeptEntryId: "e1", tokensBefore: 1 });
    const text = renderContextText(chain.entries, { kind: "summary", key: "e2" });
    expect(text?.text).toBe("摘要正文");
  });

  it("未命中 / 参数不匹配 → null（调用方转 404）", () => {
    const chain = new Chain();
    chain.system({ preamble: "P" }, []);
    chain.user("问题");
    expect(renderContextText(chain.entries, { kind: "section", name: "nope" })).toBeNull();
    expect(renderContextText(chain.entries, { kind: "section" })).toBeNull();
    expect(renderContextText(chain.entries, { kind: "tool", name: "nope" })).toBeNull();
    expect(renderContextText(chain.entries, { kind: "turn", key: "nope" })).toBeNull();
    expect(renderContextText(chain.entries, { kind: "summary", key: "e2" })).toBeNull();
  });
});
