import { resolve } from "node:path";
import type { Api, Model } from "@earendil-works/pi-ai";
import {
  AgentSession,
  createAgentSessionFromServices,
  createAgentSessionServices,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSessionServices,
} from "@earendil-works/pi-coding-agent";
import type { ToolContext } from "@whispering233/ai-editor-tools";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import { resolveAgentDir, sessionsDirOf } from "./paths.js";
import { createProposalSink, defaultProposalStore, type ProposalStore } from "./proposals.js";
import { buildResourceLoaderOptions } from "./resources.js";
import { DEFAULT_SESSION_PURPOSE, type PromptOverrides, type SessionPurpose } from "./system-prompt.js";
import { assertSessionPurposeMatchesToolContext, createCustomTools, type ProposalSink } from "./tools.js";
import { resolveModelRef } from "./model-selection.js";

export type ThinkingLevel = Parameters<AgentSession["setThinkingLevel"]>[0];

export class NoModelConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoModelConfiguredError";
  }
}

export interface ProjectRuntimeInput {
  projectRoot: string;
  kind: WorkspaceKind;
  toolContext: ToolContext;
  purpose?: SessionPurpose;
  agentDir?: string;
  modelRuntime?: ModelRuntime;
  settingsManager?: SettingsManager;
  sessionManager?: SessionManager;
  model?: Model<Api>;
  thinkingLevel?: ThinkingLevel;
  promptOverrides?: PromptOverrides;
  premise?: string;
  logline?: string;
  proposalStore?: ProposalStore;
  proposalSink?: ProposalSink;
}

export interface ProjectRuntime {
  session: AgentSession;
  services: AgentSessionServices;
  sessionManager: SessionManager;
  settingsManager: SettingsManager;
  modelRuntime: ModelRuntime;
  dispose(): void;
}

export async function resolveDefaultModel(runtime: ModelRuntime, settings: SettingsManager): Promise<Model<Api>> {
  const available = await runtime.getAvailable();
  const ref = resolveModelRef({
    defaultProvider: settings.getDefaultProvider(),
    defaultModel: settings.getDefaultModel(),
    isConfigured: (provider, modelId) => runtime.getModel(provider, modelId) !== undefined,
    available: available.map((model) => ({ provider: model.provider, modelId: model.id })),
  });
  const resolved = ref === null ? undefined : runtime.getModel(ref.provider, ref.modelId);
  if (resolved !== undefined) return resolved;
  throw new NoModelConfiguredError(
    "未配置可用模型：请先在 设置 → AI 模型 录入 API key，或在 设置 → 高级 的 auth.json / models.json 里配置 provider 凭据",
  );
}

export async function createProjectRuntime(input: ProjectRuntimeInput): Promise<ProjectRuntime> {
  const purpose = input.purpose ?? DEFAULT_SESSION_PURPOSE;
  assertSessionPurposeMatchesToolContext({ purpose, toolContext: input.toolContext });
  const projectRoot = resolve(input.projectRoot);
  const agentDir = resolveAgentDir(input.agentDir);

  const sessionManager =
    input.sessionManager ??
    SessionManager.create(projectRoot, sessionsDirOf(projectRoot, purpose));
  const settingsManager =
    input.settingsManager ?? SettingsManager.create(projectRoot, agentDir, { projectTrusted: false });

  const services = await createAgentSessionServices({
    cwd: projectRoot,
    agentDir,
    settingsManager,
    ...(input.modelRuntime === undefined ? {} : { modelRuntime: input.modelRuntime }),
    resourceLoaderOptions: buildResourceLoaderOptions(
      projectRoot,
      input.kind,
      purpose,
      input.promptOverrides,
      input.logline ?? "",
      input.premise ?? "",
    ),
  });

  const model = input.model ?? (await resolveDefaultModel(services.modelRuntime, settingsManager));

  const proposalSink = input.proposalSink ?? createProposalSink({ store: input.proposalStore ?? defaultProposalStore });

  const { session } = await createAgentSessionFromServices({
    services,
    sessionManager,
    model,
    ...(input.thinkingLevel === undefined ? {} : { thinkingLevel: input.thinkingLevel }),
    noTools: "builtin",
    customTools: createCustomTools({
      toolContext: input.toolContext,
      proposalSink,
      kind: input.kind,
      purpose,
      ...(purpose === "completion" ? { includeTools: [] as const } : {}),
    }),
  });

  return {
    session,
    services,
    sessionManager,
    settingsManager,
    modelRuntime: services.modelRuntime,
    dispose: () => session.dispose(),
  };
}
