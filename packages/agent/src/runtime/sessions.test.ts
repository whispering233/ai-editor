// 末条可见文本（会话列表摘要 → 客户端会话标题）的纯函数口径
//
// 触发本测试的缺陷（ui-verifier 像素走查实录）：会话标题栏出现工具结果 JSON
// `{"author_id":"jiangnan","author_name":"江南",…}`——以工具调用收尾的轮次（练习点评 / 出题、
// 小说侧提案类工具）会把工具输出当成「末条可见文本」。
// 契约：`docs/api/80-api-chat.md`（会话列表 `lastMessage` = 最后一条**非工具**可见文本摘要）。
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import type { AssistantMessage, SystemMessage, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";
import type { SessionEntry } from "./sessions.js";
import {
  assertBranchContinuable,
  assertBranchTarget,
  BranchTargetMissingError,
  buildBranchPoints,
  lastVisibleSessionText,
  listProjectSessions,
  projectSessionMessages,
  readProjectSession,
  readProjectSessionBranch,
  sessionSummaryFields,
} from "./sessions.js";

const USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function userMessage(content: string): UserMessage {
  return { role: "user", content, timestamp: 1_700_000_000_000 };
}

function assistantText(text: string): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: "openai-completions",
    provider: "faux",
    model: "faux-1",
    usage: USAGE,
    stopReason: "stop",
    timestamp: 1_700_000_000_000,
  };
}

function assistantToolCall(name: string): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "toolCall", id: "call-1", name, arguments: {} }],
    api: "openai-completions",
    provider: "faux",
    model: "faux-1",
    usage: USAGE,
    stopReason: "toolUse",
    timestamp: 1_700_000_000_000,
  };
}

function toolResult(content: string): ToolResultMessage {
  return {
    role: "toolResult",
    content,
    toolCallId: "call-1",
    isError: false,
    timestamp: 1_700_000_000_000,
  };
}

/** 造 pi 会话条目（只关心 message 型；类型细节用 cast 抹平，本文件只钉投影口径） */
function entry(id: string, message: unknown): SessionEntry {
  return { type: "message", id, message } as unknown as SessionEntry;
}

describe("lastVisibleSessionText（末条可见文本，列表摘要 / 会话标题用）", () => {
  it("以工具结果收尾的轮次 → 取工具之前的那条文本（**不**返回工具 JSON）", () => {
    const json = '{"author_id":"jiangnan","author_name":"江南","customized":false}';
    const entries = [
      entry("e1", userMessage("请点评我的自由练习稿")),
      entry("e2", assistantToolCall("get_style_notes")),
      entry("e3", toolResult(json)),
    ];
    expect(lastVisibleSessionText(entries)).toBe("请点评我的自由练习稿");
  });

  it("assistant 正文在工具调用之后落盘 → 取该正文（同一轮先工具后结论的形态）", () => {
    const entries = [
      entry("e1", userMessage("请点评我的仿写稿")),
      entry("e2", assistantToolCall("submit_style_feedback")),
      entry("e3", toolResult('{"saved":true,"dimension_count":3}')),
      entry("e4", assistantText("已按三个维度给出点评。")),
    ];
    expect(lastVisibleSessionText(entries)).toBe("已按三个维度给出点评。");
  });

  it("整个会话只有工具消息 → 空串（上层渲染成「（空会话）」，不显示工具 JSON）", () => {
    const entries = [entry("e1", toolResult('{"saved":true}'))];
    expect(lastVisibleSessionText(entries)).toBe("");
  });

  it("跳过空文本与未知角色条目，继续向前找（非 message 条目也不参与）", () => {
    const entries = [
      entry("e1", userMessage("第一句")),
      entry("e2", assistantText("   ")),
      { type: "custom", id: "e3", customType: "x", data: {} } as unknown as SessionEntry,
      entry("e4", assistantText("最后一句")),
    ];
    expect(lastVisibleSessionText(entries)).toBe("最后一句");
  });
});

// ============ 活动分支口径（编辑重发 / 重新生成留下的旁支不参与历史与计数） ============

describe("readProjectSession / sessionSummaryFields 的活动分支口径", () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  /** 造一个带旁支的真实会话文件：user → 旧回答；再把叶子移回 user、追加新回答（旧回答成旁支） */
  function branchFixture(): { root: string; sessionId: string } {
    const root = mkdtempSync(join(tmpdir(), "ai-editor-session-branch-"));
    roots.push(root);
    const sessionsDir = join(root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const manager = SessionManager.create(root, sessionsDir);
    const userId = manager.appendMessage(userMessage("旧问题"));
    manager.appendMessage(assistantText("旧回答"));
    manager.branch(userId);
    manager.appendMessage(assistantText("新回答"));
    return { root, sessionId: manager.getSessionId() };
  }

  it("branchEntries 只含活动分支；entries 仍是整份文件（计费 / 思维链定位用）", async () => {
    const { root, sessionId } = branchFixture();
    const opened = await readProjectSession(root, sessionId);
    expect(opened).not.toBeNull();
    expect(opened!.entries.filter((candidate) => candidate.type === "message")).toHaveLength(3);
    expect(projectSessionMessages(opened!.branchEntries).map((message) => message.content)).toEqual([
      "旧问题",
      "新回答",
    ]);
  });

  it("sessionSummaryFields：messageCount / lastMessage 都按活动分支（旁支不计入、不当标题）", async () => {
    const { root } = branchFixture();
    const info = (await listProjectSessions(root))[0]!;
    expect(await sessionSummaryFields(root, "chat", info)).toEqual({ lastMessage: "新回答", messageCount: 2 });
  });

  it("sessionSummaryFields 按 info 打开，不再按 id 重扫目录", async () => {
    const { root } = branchFixture();
    const info = (await listProjectSessions(root))[0]!;
    const spy = vi.spyOn(SessionManager, "list");
    spy.mockClear();
    await sessionSummaryFields(root, "chat", info);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("线性会话不变：branchEntries 与 entries 同集合同顺序", async () => {
    const root = mkdtempSync(join(tmpdir(), "ai-editor-session-linear-"));
    roots.push(root);
    const sessionsDir = join(root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const manager = SessionManager.create(root, sessionsDir);
    manager.appendMessage(userMessage("问"));
    manager.appendMessage(assistantText("答"));
    const info = (await listProjectSessions(root))[0]!;
    const opened = await readProjectSession(root, manager.getSessionId());
    expect(opened!.branchEntries.map((candidate) => candidate.id)).toEqual(
      opened!.entries.map((candidate) => candidate.id),
    );
    expect(await sessionSummaryFields(root, "chat", info)).toEqual({ lastMessage: "答", messageCount: 2 });
  });
});

// ============ 分支点与从旧分支继续（2026-12） ============

describe("buildBranchPoints / readProjectSessionBranch", () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  function systemMessage(text: string): SystemMessage {
    return { role: "system", content: [{ type: "text", text }], timestamp: 1_700_000_000_000 };
  }

  /** 模拟 edit / regenerate：旧 user + 旧回答；leaf 回到父节点后追加新 user + 新回答（user 兄弟） */
  function siblingUserFixture(): {
    root: string;
    sessionId: string;
    oldUserId: string;
    oldAssistantId: string;
    newUserId: string;
    newAssistantId: string;
  } {
    const root = mkdtempSync(join(tmpdir(), "ai-editor-session-branches-"));
    roots.push(root);
    const sessionsDir = join(root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const manager = SessionManager.create(root, sessionsDir);
    const oldUserId = manager.appendMessage(userMessage("旧问题"));
    const oldAssistantId = manager.appendMessage(assistantText("旧回答"));
    manager.resetLeaf();
    const newUserId = manager.appendMessage(userMessage("新问题"));
    const newAssistantId = manager.appendMessage(assistantText("新回答"));
    return { root, sessionId: manager.getSessionId(), oldUserId, oldAssistantId, newUserId, newAssistantId };
  }

  it("user 兄弟 → 活动分支与预览各算一份 branchPoints；预览不改变 active leaf", async () => {
    const fixture = siblingUserFixture();
    const active = await readProjectSessionBranch(fixture.root, fixture.sessionId);
    expect(active).not.toBeNull();
    expect(active!.leafId).toBe(fixture.newAssistantId);
    expect(active!.activeLeafId).toBe(fixture.newAssistantId);
    expect(active!.branchPoints).toEqual([
      {
        messageId: fixture.newUserId,
        alternatives: [
          {
            leafId: fixture.oldAssistantId,
            questionPreview: "旧问题",
            answerPreview: "旧回答",
            continuable: true,
            createdAt: expect.any(String),
          },
        ],
      },
    ]);
    expect(projectSessionMessages(active!.branchEntries).map((message) => message.content)).toEqual([
      "新问题",
      "新回答",
    ]);
    expect(buildBranchPoints(active!.entries, active!.leafId!)).toEqual(active!.branchPoints);

    const preview = await readProjectSessionBranch(fixture.root, fixture.sessionId, fixture.oldAssistantId);
    expect(preview!.leafId).toBe(fixture.oldAssistantId);
    expect(preview!.activeLeafId).toBe(fixture.newAssistantId);
    expect(projectSessionMessages(preview!.branchEntries).map((message) => message.content)).toEqual([
      "旧问题",
      "旧回答",
    ]);
    expect(preview!.branchPoints).toEqual([
      {
        messageId: fixture.oldUserId,
        alternatives: [
          {
            leafId: fixture.newAssistantId,
            questionPreview: "新问题",
            answerPreview: "新回答",
            continuable: true,
            createdAt: expect.any(String),
          },
        ],
      },
    ]);
  });

  it("system / 悬空 toolCall / tool 结果不可继续；预览仍可读", async () => {
    const root = mkdtempSync(join(tmpdir(), "ai-editor-session-continue-"));
    roots.push(root);
    const sessionsDir = join(root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const manager = SessionManager.create(root, sessionsDir);
    const systemId = manager.appendMessage(systemMessage("sys"));
    expect(() => assertBranchTarget(manager.getEntries(), systemId)).toThrow(BranchTargetMissingError);
    manager.appendMessage(userMessage("问"));
    const assistantId = manager.appendMessage(assistantToolCall("get_outline"));
    expect(() => assertBranchContinuable(manager.getEntries(), assistantId)).toThrow(BranchTargetMissingError);

    const preview = await readProjectSessionBranch(root, manager.getSessionId(), assistantId);
    expect(preview).not.toBeNull();
    expect(projectSessionMessages(preview!.branchEntries).map((message) => message.content)).toEqual(["问", ""]);

    const toolId = manager.appendMessage(toolResult("{}"));
    expect(() => assertBranchContinuable(manager.getEntries(), toolId)).toThrow(BranchTargetMissingError);
  });

  it("工具结果末端的旁支：continuable=false，预览仍可读", async () => {
    const root = mkdtempSync(join(tmpdir(), "ai-editor-session-tool-tip-"));
    roots.push(root);
    const sessionsDir = join(root, "sessions");
    mkdirSync(sessionsDir, { recursive: true });
    const manager = SessionManager.create(root, sessionsDir);
    manager.appendMessage(userMessage("旧问题"));
    manager.appendMessage(assistantToolCall("get_outline"));
    manager.appendMessage(toolResult("{}"));
    manager.resetLeaf();
    manager.appendMessage(userMessage("新问题"));
    const newAssistantId = manager.appendMessage(assistantText("新回答"));

    const points = buildBranchPoints(manager.getEntries(), newAssistantId);
    expect(points).toHaveLength(1);
    const alternative = points[0]!.alternatives[0]!;
    expect(alternative).toMatchObject({ questionPreview: "旧问题", continuable: false });

    const preview = await readProjectSessionBranch(root, manager.getSessionId(), alternative.leafId);
    expect(preview).not.toBeNull();
    expect(projectSessionMessages(preview!.branchEntries).map((message) => message.content)).toEqual([
      "旧问题",
      "",
      "{}",
    ]);
  });
});
