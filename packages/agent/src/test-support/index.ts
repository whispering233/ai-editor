// agent 测试装配基座（唯一入口）
//
// 只搬「与所测行为无关的装配不变量」：离线模型环境 / 临时目录 / pi 消息与事件构造。
// 文件头契约、用例内断言顺序与断言取值留在用例里（DAMP，不是 DRY）。约定见
// `docs/design/build.md`「测试装配（test-support）」：每个导出最多 2 个参数。
// 临时目录清理带 `maxRetries`：Windows 上 `force` 只吞 ENOENT，句柄未放时抛 EPERM。

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { fauxProvider, InMemoryCredentialStore, type Api, type AssistantMessage, type Model } from "@earendil-works/pi-ai";
import { ModelRuntime, type AgentSessionEvent } from "@earendil-works/pi-coding-agent";

/** 空用量（占位 usage；断言不读它） */
export const EMPTY_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

/** 建一个临时目录并登记清理（用例结束统一删） */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

export interface FauxModelEnv {
  modelRuntime: ModelRuntime;
  model: Model<Api>;
  faux: ReturnType<typeof fauxProvider>;
}

/** 离线模型环境：faux provider + 内存凭据（不联网、不读宿主 auth.json） */
export async function fauxModelEnv(): Promise<FauxModelEnv> {
  const faux = fauxProvider({ models: [{ id: "faux-1", name: "Faux 1", contextWindow: 128_000, maxTokens: 8192 }] });
  const credentials = new InMemoryCredentialStore();
  await credentials.modify(faux.provider.id, async () => ({ type: "api_key", key: "faux-key" }));
  const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: null, refreshOnCreate: false });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.refresh({ allowNetwork: false });
  const model = modelRuntime.getModel(faux.provider.id, "faux-1");
  if (model === undefined) throw new Error("faux 模型未注册进 ModelRuntime");
  return { modelRuntime, model, faux };
}

export interface OfflineRuntime {
  env: FauxModelEnv;
  /** 临时项目目录（隔离 outline.json / sessions / AGENTS.md） */
  projectRoot: string;
  /** 临时 agent dir（隔离 pi 配置与凭据） */
  agentDir: string;
}

/** 离线模型环境 + 两个隔离目录（用例只关心三者都在临时目录里） */
export async function offlineRuntime(prefix: string): Promise<OfflineRuntime> {
  return { env: await fauxModelEnv(), projectRoot: tempDir(`${prefix}project-`), agentDir: tempDir(`${prefix}agentdir-`) };
}

/** 造 assistant 消息（content 由用例给；`overrides` 只覆盖被断言的字段） */
export function assistantMessage(
  content: AssistantMessage["content"],
  overrides: Partial<AssistantMessage> = {},
): AssistantMessage {
  return {
    role: "assistant",
    content,
    api: "openai-completions",
    provider: "faux",
    model: "faux-1",
    usage: EMPTY_USAGE,
    stopReason: "stop",
    timestamp: 1_700_000_000_000,
    ...overrides,
  };
}

/** pi 会话事件（联合类型很宽，用例只喂被投影读到的字段） */
export function sessionEvent(value: unknown): AgentSessionEvent {
  return value as AgentSessionEvent;
}
