import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { fauxProvider, InMemoryCredentialStore, type Api, type AssistantMessage, type Model } from "@earendil-works/pi-ai";
import { ModelRuntime, type AgentSessionEvent } from "@earendil-works/pi-coding-agent";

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
  projectRoot: string;
  agentDir: string;
}

export async function offlineRuntime(prefix: string): Promise<OfflineRuntime> {
  return { env: await fauxModelEnv(), projectRoot: tempDir(`${prefix}project-`), agentDir: tempDir(`${prefix}agentdir-`) };
}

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

export function sessionEvent(value: unknown): AgentSessionEvent {
  return value as AgentSessionEvent;
}
