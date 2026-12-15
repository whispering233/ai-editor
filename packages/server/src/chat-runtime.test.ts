import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fauxAssistantMessage, fauxText, type TranscriptContext } from "@earendil-works/pi-ai";

import { createProjectRuntime, defaultProposalStore, openProjectSessionManager, type Proposal, type ProjectRuntime } from "@whispering233/ai-editor-agent";
import type { Db } from "@whispering233/ai-editor-db";
import { acquireProjectRuntime, beginActiveChat, beginActiveStream, disposeProjectRuntime, hasActiveChat, hasActiveStream, type ChatProjectTarget, type RuntimeFactory } from "./chat-runtime.js";
import { createFauxEnv, waitFor, type FauxEnv } from "./test-support/index.js";

beforeAll(() => {
  const home = mkdtempSync(join(tmpdir(), "ai-editor-chat-runtime-home-"));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  expect(homedir()).toBe(home);
});

type StubRuntime = ProjectRuntime & { disposed: boolean };

function createStubFactory(): { factory: RuntimeFactory; calls: () => number } {
  let calls = 0;
  const factory: RuntimeFactory = async ({ sessionFile }) => {
    calls += 1;
    const runtime = {
      session: { sessionFile },
      disposed: false,
      dispose: () => {
        runtime.disposed = true;
      },
    } as unknown as StubRuntime;
    return runtime;
  };
  return { factory, calls: () => calls };
}

function isDisposed(runtime: ProjectRuntime): boolean {
  return (runtime as StubRuntime).disposed === true;
}

function targetOf(root: string): ChatProjectTarget {
  return { root, projectId: "proj-1", db: {} as Db, kind: "novel" };
}

function fakeProposal(): Proposal {
  return {
    proposal_id: "prop-test",
    project_id: "proj-1",
    type: "create_entity",
    createdAt: new Date().toISOString(),
  } as unknown as Proposal;
}

beforeEach(() => {
  disposeProjectRuntime();
});
afterEach(() => {
  disposeProjectRuntime();
});

describe("运行时池", () => {
  it("同用途 + 同会话复用同一运行时（工厂只调一次）", async () => {
    const { factory, calls } = createStubFactory();
    const target = targetOf("/tmp/proj-reuse");
    const first = await acquireProjectRuntime(target, "/tmp/proj-reuse/sessions/a.jsonl", factory);
    const second = await acquireProjectRuntime(target, "/tmp/proj-reuse/sessions/a.jsonl", factory);
    expect(second).toBe(first);
    expect(calls()).toBe(1);
  });

  it("建另一类用途的槽不释放聊天槽", async () => {
    const { factory, calls } = createStubFactory();
    const target = targetOf("/tmp/proj-coexist");
    const chat = await acquireProjectRuntime(target, "/tmp/proj-coexist/sessions/a.jsonl", factory);
    const other = await acquireProjectRuntime(target, undefined, factory, { purpose: "deduction" });
    expect(other).not.toBe(chat);
    expect(calls()).toBe(2);
    expect(isDisposed(chat)).toBe(false);
    expect(isDisposed(other)).toBe(false);
  });

  it("换会话只淘汰同类槽：不动其它用途、不清提案仓", async () => {
    const { factory } = createStubFactory();
    const target = targetOf("/tmp/proj-evict");
    const chatA = await acquireProjectRuntime(target, "/tmp/proj-evict/sessions/a.jsonl", factory);
    const deduction = await acquireProjectRuntime(target, undefined, factory, { purpose: "deduction" });
    defaultProposalStore.set(fakeProposal());
    expect(defaultProposalStore.size()).toBe(1);

    const chatB = await acquireProjectRuntime(target, "/tmp/proj-evict/sessions/b.jsonl", factory);
    expect(isDisposed(chatA)).toBe(true);
    expect(isDisposed(chatB)).toBe(false);
    expect(isDisposed(deduction)).toBe(false);
    expect(defaultProposalStore.size()).toBe(1);
  });

  it("disposeProjectRuntime 释放所有槽并清空提案仓", async () => {
    const { factory } = createStubFactory();
    const target = targetOf("/tmp/proj-dispose");
    const chat = await acquireProjectRuntime(target, "/tmp/proj-dispose/sessions/a.jsonl", factory);
    const deduction = await acquireProjectRuntime(target, undefined, factory, { purpose: "deduction" });
    defaultProposalStore.set(fakeProposal());

    disposeProjectRuntime();
    expect(isDisposed(chat)).toBe(true);
    expect(isDisposed(deduction)).toBe(true);
    expect(defaultProposalStore.size()).toBe(0);

    const again = await acquireProjectRuntime(target, "/tmp/proj-dispose/sessions/a.jsonl", factory);
    expect(again).not.toBe(chat);
  });
});

describe("两层在途流判定", () => {
  it("补全流不占 CHAT_BUSY 名额，但设置守卫看得见", () => {
    const root = "/tmp/proj-streams";
    const completion = beginActiveStream(root, "completion");
    expect(hasActiveChat(root)).toBe(false);
    expect(hasActiveStream(root)).toBe(true);
    expect(hasActiveStream(root, "chat")).toBe(false);
    completion.release();
    expect(hasActiveStream(root)).toBe(false);

    const chat = beginActiveChat(root);
    expect(hasActiveChat(root)).toBe(true);
    expect(hasActiveStream(root)).toBe(true);
    chat.release();
    expect(hasActiveStream(root)).toBe(false);
  });

  it("项目之间互不干扰", () => {
    const a = beginActiveStream("/tmp/proj-a", "completion");
    expect(hasActiveChat("/tmp/proj-b")).toBe(false);
    expect(hasActiveStream("/tmp/proj-b")).toBe(false);
    a.release();
  });
});

function runtimeFactoryOf(env: FauxEnv): RuntimeFactory {
  return ({ target, sessionFile }) =>
    createProjectRuntime({
      projectRoot: target.root,
      kind: target.kind,
      toolContext: { db: target.db, outlineDir: target.root, projectId: target.projectId },
      modelRuntime: env.modelRuntime,
      model: env.model,
      sessionManager: openProjectSessionManager(target.root, sessionFile),
    });
}

function assistantText(runtime: ProjectRuntime): string {
  return runtime.session.sessionManager
    .getEntries()
    .flatMap((entry) => (entry.type === "message" && entry.message.role === "assistant" ? [JSON.stringify(entry.message)] : []))
    .join("\n");
}

describe("两个 AgentSession 并发 prompt", () => {
  const roots: string[] = [];
  let base: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), "ai-editor-concurrent-"));
    roots.push(base);
  });
  afterEach(() => {
    for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it("一路被挂起时另一路仍能跑完，且两路文本不交叉", async () => {
    const env = await createFauxEnv();
    const factory = runtimeFactoryOf(env);
    const projectA = join(base, "book-a");
    const projectB = join(base, "book-b");

    let releaseGate: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    env.faux.setResponses([
      async (context: TranscriptContext) => {
        env.requests.push(context);
        await gate;
        return fauxAssistantMessage([fauxText("甲路文本")]);
      },
      (context: TranscriptContext) => {
        env.requests.push(context);
        return fauxAssistantMessage([fauxText("乙路文本")]);
      },
    ]);

    const runtimeA = await factory({ target: targetOf(projectA) });
    const runtimeB = await factory({ target: targetOf(projectB) });
    try {
      const promptA = runtimeA.session.prompt("甲提问");
      await waitFor(() => env.requests.length === 1);

      const promptB = runtimeB.session.prompt("乙提问");
      await promptB;
      expect(env.requests).toHaveLength(2);

      releaseGate?.();
      await promptA;

      const textA = assistantText(runtimeA);
      const textB = assistantText(runtimeB);
      expect(textA).toContain("甲路文本");
      expect(textA).not.toContain("乙路文本");
      expect(textB).toContain("乙路文本");
      expect(textB).not.toContain("甲路文本");
    } finally {
      runtimeA.dispose();
      runtimeB.dispose();
    }
  });
});
