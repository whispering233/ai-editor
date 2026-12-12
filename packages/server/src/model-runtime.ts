import { ModelRuntime, SettingsManager } from "@earendil-works/pi-coding-agent";
import { resolveAgentDir, resolveModelRef, type ProjectRuntime } from "@whispering233/ai-editor-agent";

export type ThinkingLevel = Parameters<SettingsManager["setDefaultThinkingLevel"]>[0];

export const PI_DEFAULT_THINKING_LEVEL: ThinkingLevel = "medium";

let runtimePromise: Promise<ModelRuntime> | undefined;
let settingsManager: SettingsManager | undefined;

export function getModelRuntime(): Promise<ModelRuntime> {
  runtimePromise ??= ModelRuntime.create();
  return runtimePromise;
}

export function getSettingsManager(): SettingsManager {
  settingsManager ??= SettingsManager.create(process.cwd(), resolveAgentDir(), { projectTrusted: false });
  return settingsManager;
}

export function resetModelRuntime(): void {
  runtimePromise = undefined;
  settingsManager = undefined;
}

export async function reloadModelRuntime(runtime: ModelRuntime): Promise<void> {
  await runtime.refresh({ allowNetwork: false });
}

export interface ActiveModelSelection {
  provider: string;
  modelId: string;
}

export async function resolveActiveSelection(
  runtime: ModelRuntime,
  settings: SettingsManager,
): Promise<ActiveModelSelection | null> {
  const available = await runtime.getAvailable();
  return resolveModelRef({
    defaultProvider: settings.getDefaultProvider(),
    defaultModel: settings.getDefaultModel(),
    isConfigured: (provider, modelId) => runtime.getModel(provider, modelId) !== undefined,
    available: available.map((model) => ({ provider: model.provider, modelId: model.id })),
  });
}

export async function applyActiveSettings(runtime: ProjectRuntime): Promise<void> {
  const { modelRuntime, settingsManager: settings, session } = runtime;
  try {
    const selection = await resolveActiveSelection(modelRuntime, settings);
    if (selection !== null) {
      const current = session.model;
      if (current === undefined || current.id !== selection.modelId || current.provider !== selection.provider) {
        const next = modelRuntime.getModel(selection.provider, selection.modelId);
        if (next !== undefined) await session.setModel(next);
      }
    }
    const level =
      settings.getModelThinkingLevel(selection?.provider ?? "", selection?.modelId ?? "") ??
      settings.getDefaultThinkingLevel();
    if (level !== undefined && session.thinkingLevel !== level) session.setThinkingLevel(level);
  } catch {
  }
}
