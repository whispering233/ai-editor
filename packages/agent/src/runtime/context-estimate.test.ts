// context-estimate 模块测试：历史会话占用估算（docs/design/20-context.md §2.1）
//
// 三条判据：
// 1. 估算口径**借用 pi**（`estimateContextTokens`），不是我们自建的 chars→token 换算——
//    所以断言方式是「与 pi-ai 直算同一个投影的结果相等」；
// 2. 空会话 → null（调用方据此不报数字，而不是报 0）；
// 3. `leafId` 决定看哪条分支（历史预览不得串到活动分支）。

import { describe, expect, it } from "vitest";
import type { Message, Usage } from "@earendil-works/pi-ai";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";
import { buildSessionProjection, type SessionEntry } from "@earendil-works/pi-coding-agent";
import { estimateSessionContextTokens } from "./context-estimate.js";

const BASE = { parentId: null, timestamp: "2026-12-07T00:00:00.000Z" };

function makeUsage(overrides: Partial<Usage> = {}): Usage {
  return {
    input: 100,
    output: 20,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    ...overrides,
  };
}

function userEntry(id: string, text: string): SessionEntry {
  return { ...BASE, id, type: "message", message: { role: "user", content: text, timestamp: 1_700_000_000_000 } };
}

function assistantEntry(id: string, text: string, usage: Usage): SessionEntry {
  return {
    ...BASE,
    id,
    type: "message",
    message: {
      role: "assistant",
      content: [{ type: "text", text }],
      api: "openai-completions",
      provider: "faux",
      model: "faux-1",
      usage,
      stopReason: "stop",
      timestamp: 1_700_000_000_000,
    },
  };
}

/** 同一条链的条目：每条父指向前面那条（pi 的分支重放按 parentId 串） */
function chain(entries: SessionEntry[]): SessionEntry[] {
  return entries.map((entry, index) => ({
    ...entry,
    parentId: index === 0 ? null : (entries[index - 1]?.id ?? null),
  }));
}

describe("estimateSessionContextTokens", () => {
  it("空会话 → null（不报 0，调用方留「未知」形态）", () => {
    expect(estimateSessionContextTokens([])).toBeNull();
  });

  it("估算值 = pi 对同一投影的直算结果（口径借用，不自建换算）", () => {
    const entries = chain([
      userEntry("e1", "先把这段看完"),
      assistantEntry("e2", "看完了", makeUsage()),
      userEntry("e3", "那这一章呢"),
    ]);
    const projection = buildSessionProjection(entries);
    const expected = estimateContextTokens(projection.messages as unknown as readonly Message[]).tokens;

    expect(estimateSessionContextTokens(entries)).toBe(expected);
    expect(estimateSessionContextTokens(entries)).toBeGreaterThan(0);
  });

  it("含压缩摘要的会话不抛错（compactionSummary 不是 pi-ai 的 Message，须先 convertToLlm）", () => {
    // 回归：直接喂 AgentMessage 会 TypeError: message.content is not iterable（summary 是字符串字段）
    const entries: SessionEntry[] = [
      { ...userEntry("e1", "早先的问题"), parentId: null },
      { ...assistantEntry("e2", "早先的回答", makeUsage()), parentId: "e1" },
      {
        ...BASE,
        id: "e3",
        parentId: "e2",
        type: "compaction",
        summary: "这里是一段压缩摘要".repeat(20),
        firstKeptEntryId: "e1",
        tokensBefore: 9000,
        usage: makeUsage(),
      } as SessionEntry,
      { ...userEntry("e4", "压缩后的新问题"), parentId: "e3" },
    ];

    expect(() => estimateSessionContextTokens(entries)).not.toThrow();
    expect(estimateSessionContextTokens(entries)).toBeGreaterThan(0);
  });

  it("leafId 决定看哪条分支（历史预览不得串到活动分支）", () => {
    // e1 用户 → [旧分支] e2a 回答 + e3a 长追问（叶子）；e1 → [活动分支] e2b 新回答（最后追加 = 活动叶子）
    const tail = "这一段追问很长，".repeat(40);
    const entries: SessionEntry[] = [
      { ...userEntry("e1", "问题"), parentId: null },
      { ...assistantEntry("e2a", "旧回答", makeUsage()), parentId: "e1" },
      { ...userEntry("e3a", tail), parentId: "e2a" },
      { ...assistantEntry("e2b", "新回答", makeUsage()), parentId: "e1" },
    ];

    const oldTokens = estimateSessionContextTokens(entries, "e3a");
    const newTokens = estimateSessionContextTokens(entries, "e2b");
    expect(oldTokens).not.toBeNull();
    expect(newTokens).not.toBeNull();
    // 旧分支多出一大段追问 ⇒ 估算必然更大（尾部按字符估算，不共用 usage）
    expect(oldTokens!).toBeGreaterThan(newTokens!);
    // 缺省 = 活动叶子（pi 的 leaf 指针），与显式传活动叶子同值
    expect(estimateSessionContextTokens(entries)).toBe(newTokens);
  });
});
