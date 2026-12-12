export interface ModelRef {
  provider: string;
  modelId: string;
}

export interface ModelSelectionInput {
  defaultProvider: string | undefined;
  defaultModel: string | undefined;
  isConfigured: (provider: string, modelId: string) => boolean;
  available: readonly ModelRef[];
}

export function resolveModelRef(input: ModelSelectionInput): ModelRef | null {
  const { defaultProvider, defaultModel, isConfigured, available } = input;
  if (defaultProvider !== undefined && defaultModel !== undefined && isConfigured(defaultProvider, defaultModel)) {
    return { provider: defaultProvider, modelId: defaultModel };
  }
  return available[0] ?? null;
}
