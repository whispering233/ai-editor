import type { SettingsLlmConfig } from "./api";

export type LlmConfigField = "model" | "thinking";

export function rollbackLlmConfig(
  field: LlmConfigField,
  current: SettingsLlmConfig,
  source: SettingsLlmConfig,
): SettingsLlmConfig {
  return field === "model"
    ? { ...current, provider: source.provider, model: source.model }
    : { ...current, thinkingLevel: source.thinkingLevel };
}
