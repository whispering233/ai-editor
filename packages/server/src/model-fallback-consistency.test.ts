// 两处模型回落必须同源：同一 runtime / settings 下 `resolveActiveSelection`（server）
// 与 `resolveDefaultModel`（agent）解析出同一个 provider + modelId。
// 分叉的可见症状是「设置页显示 A、聊天实际用 B」，且不报错。
// 注：`applyActiveSettings` / `resolveActiveSelection` 的既有语义测试在 `model-runtime.test.ts`。
import { describe, expect, it } from "vitest";
import { SettingsManager } from "@earendil-works/pi-coding-agent";
import type { Api, Model } from "@earendil-works/pi-ai";
import { NoModelConfiguredError, resolveDefaultModel } from "@whispering233/ai-editor-agent";
import { resolveActiveSelection } from "./model-runtime.js";

const A = { provider: "a", id: "m1" } as Model<Api>;
const B = { provider: "b", id: "m2" } as Model<Api>;

type StubRuntime = Parameters<typeof resolveDefaultModel>[0];

/** 目录里只有 `models` 可命中；`available` 模拟 pi 返回的可用模型顺序 */
function stub(models: readonly Model<Api>[], available: readonly Model<Api>[]): StubRuntime {
  return {
    getModel: (provider: string, id: string) => models.find((model) => model.provider === provider && model.id === id),
    getAvailable: async () => available,
  } as unknown as StubRuntime;
}

function settings(defaultProvider?: string, defaultModel?: string): SettingsManager {
  return SettingsManager.inMemory({ defaultProvider, defaultModel });
}

describe("模型回落：server 与 agent 同源", () => {
  it("已选命中：两处都取它（不取可用列表首位）", async () => {
    const runtime = stub([A, B], [B, A]);
    const s = settings("a", "m1");

    await expect(resolveActiveSelection(runtime, s)).resolves.toEqual({ provider: "a", modelId: "m1" });
    const model = await resolveDefaultModel(runtime, s);
    expect({ provider: model.provider, modelId: model.id }).toEqual({ provider: "a", modelId: "m1" });
  });

  it("已选失效：两处都回落首个可用", async () => {
    const runtime = stub([A, B], [B, A]);
    const s = settings("a", "gone");

    await expect(resolveActiveSelection(runtime, s)).resolves.toEqual({ provider: "b", modelId: "m2" });
    const model = await resolveDefaultModel(runtime, s);
    expect({ provider: model.provider, modelId: model.id }).toEqual({ provider: "b", modelId: "m2" });
  });

  it("无可用模型：server 得 null，agent 抛 NoModelConfiguredError", async () => {
    const runtime = stub([], []);
    const s = settings("a", "m1");

    await expect(resolveActiveSelection(runtime, s)).resolves.toBeNull();
    await expect(resolveDefaultModel(runtime, s)).rejects.toBeInstanceOf(NoModelConfiguredError);
  });
});
