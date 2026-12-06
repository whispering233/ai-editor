// 模型回落规则的纯函数真值表：命中已选 → 用它；否则首个可用；都没有 → null。
// 两处调用点的一致性在 server 的 `model-runtime.test.ts` 里做交叉断言。
import { describe, expect, it } from "vitest";
import { resolveModelRef, type ModelSelectionInput } from "./model-selection.js";

function input(patch: Partial<ModelSelectionInput> = {}): ModelSelectionInput {
  return {
    defaultProvider: undefined,
    defaultModel: undefined,
    isConfigured: () => false,
    available: [],
    ...patch,
  };
}

describe("resolveModelRef", () => {
  it("已选模型能取到：用它（即使可用列表里还有别的）", () => {
    expect(
      resolveModelRef(
        input({
          defaultProvider: "a",
          defaultModel: "m1",
          isConfigured: (provider, modelId) => provider === "a" && modelId === "m1",
          available: [
            { provider: "b", modelId: "m2" },
            { provider: "a", modelId: "m1" },
          ],
        }),
      ),
    ).toEqual({ provider: "a", modelId: "m1" });
  });

  it("已选模型取不到（被删 / 改名 / 没凭据）：回落首个可用", () => {
    expect(
      resolveModelRef(
        input({
          defaultProvider: "a",
          defaultModel: "gone",
          available: [
            { provider: "b", modelId: "m2" },
            { provider: "c", modelId: "m3" },
          ],
        }),
      ),
    ).toEqual({ provider: "b", modelId: "m2" });
  });

  it("只配了一半（provider 有 model 无 / 反之）：等同没配，回落首个可用", () => {
    expect(resolveModelRef(input({ defaultProvider: "a", available: [{ provider: "b", modelId: "m2" }] }))).toEqual({
      provider: "b",
      modelId: "m2",
    });
    expect(resolveModelRef(input({ defaultModel: "m1", available: [{ provider: "b", modelId: "m2" }] }))).toEqual({
      provider: "b",
      modelId: "m2",
    });
  });

  it("没有任何可用模型：null（不兜底到硬编码模型）", () => {
    expect(resolveModelRef(input({ defaultProvider: "a", defaultModel: "m1" }))).toBeNull();
  });
});
