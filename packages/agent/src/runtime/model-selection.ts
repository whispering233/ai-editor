// 模型激活 / 回落的纯规则（无 pi 依赖，可单测）
//
// 唯一规则：pi settings 的 `defaultProvider` + `defaultModel` 在目录里**真能取到**就用它，
// 否则取首个可用模型；两者都没有 → `null`。错误语义留在调用点：
// - server `resolveActiveSelection` → 返回 `null`（设置页展示 / 展示态校验）；
// - agent `resolveDefaultModel` → 抛 `NoModelConfiguredError`（装配会话）。
//
// 为什么必须单源：两份实现分叉的可见症状是「设置页显示 A、聊天实际用 B」，且不报错。
// 口径见 `docs/design/architecture.md`「模型激活与回落规则单源」。
export interface ModelRef {
  provider: string;
  modelId: string;
}

export interface ModelSelectionInput {
  defaultProvider: string | undefined;
  defaultModel: string | undefined;
  /** 目录里真能取到该模型（pi `ModelRuntime.getModel` 非 undefined） */
  isConfigured: (provider: string, modelId: string) => boolean;
  /** 当前可用模型（pi 目录顺序；已配凭据者） */
  available: readonly ModelRef[];
}

/** 已选模型命中则用它，否则首个可用；都没有 → null（不兜底到任何硬编码模型） */
export function resolveModelRef(input: ModelSelectionInput): ModelRef | null {
  const { defaultProvider, defaultModel, isConfigured, available } = input;
  if (defaultProvider !== undefined && defaultModel !== undefined && isConfigured(defaultProvider, defaultModel)) {
    return { provider: defaultProvider, modelId: defaultModel };
  }
  return available[0] ?? null;
}
