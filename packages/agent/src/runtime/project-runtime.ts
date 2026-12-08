// pi 运行时：一个项目的会话运行时装配
//
// 装配顺序（每步的「为什么」见 docs/design/architecture.md「AI 运行时」）：
//   项目根 + agent dir → SessionManager（项目 sessions/）→ SettingsManager（项目配置不参与）
//   → createAgentSessionServices（ModelRuntime + 资源加载）→ 解析模型 → AgentSession（builtin 工具关闭 + 领域工具）
//
// 一个项目一个运行时实例：server 层在打开/切换项目时创建与释放（单项目单在途流）。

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

/** 思考强度（取自 AgentSession 的公开签名，避免直接依赖 pi-agent-core 类型） */
export type ThinkingLevel = Parameters<AgentSession["setThinkingLevel"]>[0];

/** 未配置任何可用模型/凭据（装配期失败；调用方决定如何呈现） */
export class NoModelConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoModelConfiguredError";
  }
}

export interface ProjectRuntimeInput {
  /** 项目根目录（AGENTS.md 与 sessions/ 都在这里） */
  projectRoot: string;
  /**
   * 工作区类型（**必填**）：决定内核提示词与工具集（`docs/design/architecture.md`
   * 「工作区类型（kind）与能力收窄」）；调用方（server）经 shared `resolveWorkspaceKind` 归一后传入。
   */
  kind: WorkspaceKind;
  /** 工具执行上下文（db / outlineDir / projectId） */
  toolContext: ToolContext;
  /**
   * 会话用途（装配的第二根轴，与 `kind` 正交；**缺省 `chat`**）：`deduction` = 剧情推演的一次性会话——
   * 换内核提示词、工具面收窄到自动权限全量 + 提交工具、【会话落 `<项目根>/sessions/deduction`】。
   * **必须与 `toolContext.deduction` 同时成立**：不一致即装配错误（早失败，见 tools.ts 的不变式）。
   */
  purpose?: SessionPurpose;
  /** pi agent dir 覆盖（缺省走 pi 的 `PI_CODING_AGENT_DIR`，即本仓的 pi 配置目录；测试隔离用） */
  agentDir?: string;
  /** 注入既有 ModelRuntime（测试/复用）；缺省由 SDK 按 agentDir 自建 */
  modelRuntime?: ModelRuntime;
  /** 注入既有 SettingsManager；缺省按「项目配置不参与」自建 */
  settingsManager?: SettingsManager;
  /** 注入既有 SessionManager；缺省按项目 sessions/ 目录自建 */
  sessionManager?: SessionManager;
  /** 显式激活模型；缺省按 pi settings 的 defaultModel / 首个可用模型解析 */
  model?: Model<Api>;
  /** 初始思考强度；缺省按 pi settings 与模型能力解析 */
  thinkingLevel?: ThinkingLevel;
  /**
   * 内核提示词覆盖（**书级** `<工作区>/prompts.json`，由 server 解析后传入；缺省 = 全用内置）。
   * **只在装配期读一次**：装配后到本运行时释放之前提示词恒定（前缀稳定性，见 20-context.md §1.1）。
   */
  promptOverrides?: PromptOverrides;
  /**
   * 项目级故事前提（`project.json` 的 `premise`，server 现读后传入；**仅小说工作区**）：
   * 拼在内核提示词之后进系统提示，见 `docs/design/10-data-model.md` §17。
   * 空串 / 缺省 = 不追加任何字节。
   */
  premise?: string;
  /**
   * 一句话主线（`project.json` 的 `logline`，server 现读后传入；**仅小说工作区**）：
   * 与 `premise` 同渠道、固定排在它之前，见 `docs/design/10-data-model.md` §17。
   * 空串 / 缺省 = 不追加任何字节。
   */
  logline?: string;
  /** 提案仓（缺省 defaultProposalStore 单例——与 confirm/reject 路由同仓消费） */
  proposalStore?: ProposalStore;
  /** 覆写提案登记回调（缺省 = createProposalSink(proposalStore)；测试/特殊装配用） */
  proposalSink?: ProposalSink;
}

/** 一个项目的 pi 运行时（会话 + 支撑服务） */
export interface ProjectRuntime {
  /** 会话（prompt/abort/subscribe/dispose 见 pi AgentSession） */
  session: AgentSession;
  /** cwd 绑定的支撑服务（模型运行时 / 设置 / 资源加载器） */
  services: AgentSessionServices;
  sessionManager: SessionManager;
  settingsManager: SettingsManager;
  modelRuntime: ModelRuntime;
  /** 释放会话订阅（项目关闭/切换时调用） */
  dispose(): void;
}

/**
 * 缺省模型解析：pi settings 的 defaultProvider+defaultModel → 首个可用模型（已配凭据者）→ 抛错。
 * 回落规则单源 = `model-selection.ts` 的 `resolveModelRef`（server 的 `resolveActiveSelection` 同源）。
 * 不在本函数兜底到任何硬编码模型——「用哪个模型」归用户配置。
 * 导出供 K5（settings 端点）复用与单测注入（stub runtime）。
 */
export async function resolveDefaultModel(runtime: ModelRuntime, settings: SettingsManager): Promise<Model<Api>> {
  const available = await runtime.getAvailable();
  const ref = resolveModelRef({
    defaultProvider: settings.getDefaultProvider(),
    defaultModel: settings.getDefaultModel(),
    isConfigured: (provider, modelId) => runtime.getModel(provider, modelId) !== undefined,
    available: available.map((model) => ({ provider: model.provider, modelId: model.id })),
  });
  // 目录在两次读取之间理论上可变（配置热更新）：取不到就与「无可用模型」同语义
  const resolved = ref === null ? undefined : runtime.getModel(ref.provider, ref.modelId);
  if (resolved !== undefined) return resolved;
  throw new NoModelConfiguredError(
    "未配置可用模型：请先在 设置 → AI 模型 录入 API key，或在 设置 → 高级 的 auth.json / models.json 里配置 provider 凭据",
  );
}

/**
 * 装配一个项目的运行时。
 * 会话文件落 `<项目根>/sessions`（不是 pi 默认的 agent dir 布局）。
 */
export async function createProjectRuntime(input: ProjectRuntimeInput): Promise<ProjectRuntime> {
  const purpose = input.purpose ?? DEFAULT_SESSION_PURPOSE;
  // 早失败：在碰 SessionManager / 模型目录之前就把「用途 ↔ 推演上下文」对账
  //（同一守卫在 createCustomTools 里还有一道，那道保护的是直接调它的调用方）
  assertSessionPurposeMatchesToolContext({ purpose, toolContext: input.toolContext });
  const projectRoot = resolve(input.projectRoot);
  const agentDir = resolveAgentDir(input.agentDir);

  const sessionManager =
    input.sessionManager ??
    // 会话目录按用途落到对应子目录（推演 / 补全都是一次性会话，pi 的发现不递归 ⇒ 不进聊天面板列表）
    SessionManager.create(projectRoot, sessionsDirOf(projectRoot, purpose));
  // 项目配置不参与：项目目录可能来自他人（备份包/共享目录），不接受其中携带的配置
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

  // 提案接线：PROPOSAL 工具执行成功 → 重建完整 Proposal 入仓 + details 携带前端载荷
  const proposalSink = input.proposalSink ?? createProposalSink({ store: input.proposalStore ?? defaultProposalStore });

  const { session } = await createAgentSessionFromServices({
    services,
    sessionManager,
    model,
    ...(input.thinkingLevel === undefined ? {} : { thinkingLevel: input.thinkingLevel }),
    // builtin（read/bash/edit/write…）全关：本项目不是编码 agent；领域工具是自定义工具，不受此开关影响
    noTools: "builtin",
    customTools: createCustomTools({
      toolContext: input.toolContext,
      proposalSink,
      kind: input.kind,
      purpose,
      // 行内补全会话的**工具面恒为空**：模型没有自查能力，上下文全靠注入段（
      // docs/design/90-inline-completion.md §3）；也省下工具声明这块前缀成本。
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
