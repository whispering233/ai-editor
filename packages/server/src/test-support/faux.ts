import { fauxProvider, InMemoryCredentialStore, type Model, type TranscriptContext } from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { createProjectRuntime, openProjectSessionManager } from "@whispering233/ai-editor-agent";
import type { RuntimeFactory } from "../chat-runtime.js";
import { readBookPromptOverrides } from "../prompts-config.js";

export interface FauxEnv {
  factory: RuntimeFactory;
  faux: ReturnType<typeof fauxProvider>;
  modelRuntime: ModelRuntime;
  model: Model<string>;
  requests: TranscriptContext[];
}

export interface FauxModel {
  faux: ReturnType<typeof fauxProvider>;
  modelRuntime: ModelRuntime;
  model: Model<string>;
}

export async function createFauxModel(options: { tokensPerSecond?: number } = {}): Promise<FauxModel> {
  const faux = fauxProvider({
    models: [{ id: "faux-1", name: "Faux 1", contextWindow: 128_000, maxTokens: 8192 }],
    ...(options.tokensPerSecond === undefined ? {} : { tokensPerSecond: options.tokensPerSecond }),
  });
  const credentials = new InMemoryCredentialStore();
  await credentials.modify(faux.provider.id, async () => ({ type: "api_key", key: "faux-key" }));
  const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: null, refreshOnCreate: false });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.refresh({ allowNetwork: false });
  const model = modelRuntime.getModel(faux.provider.id, "faux-1");
  if (model === undefined) throw new Error("faux 模型未注册进 ModelRuntime");
  return { faux, modelRuntime, model };
}

export async function createFauxEnv(options: { tokensPerSecond?: number } = {}): Promise<FauxEnv> {
  const { faux, modelRuntime, model } = await createFauxModel(options);

  const requests: TranscriptContext[] = [];
  const factory: RuntimeFactory = ({ target, sessionFile }) =>
    createProjectRuntime({
      projectRoot: target.root,
      kind: target.kind,
      toolContext: { db: target.db, outlineDir: target.root, projectId: target.projectId },
      promptOverrides: readBookPromptOverrides(target.root, target.kind),
      modelRuntime,
      model,
      sessionManager: openProjectSessionManager(target.root, sessionFile),
    });
  return { factory, faux, modelRuntime, model, requests };
}
