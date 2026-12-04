// 设置路由：GET/PUT /api/v1/settings/llm（pi 数据源）
//
// 契约 = docs/api/90-api-settings.md；配置载体与读写边界 = docs/design/config.md。
//
// **本模块不持有任何配置**：模型目录 / 凭据 / 运行参数全部来自 pi（`ModelRuntime` +
// pi 配置目录的 auth.json / models.json / settings.json，缺省 `~/.ai-editor/pi-agent`），
// 本端点只做「读快照 + 写 pi」。
// 凭据解析顺序（`pi-ai` auth/resolve.js；**升级 pi 时必须复查**）——**auth.json 存量凭据优先**（一家一条，值可
// 为字面 key / `$ENV_VAR` 引用 / `!命令`）→ 该家无条目时才回落到 provider 内置环境变量
// （`DEEPSEEK_API_KEY` 等）——环境变量是兜底，不是与凭据并存的第二个来源。
//
// 写入语义（两个入口互不影响）：
// - provider/model/thinking_level → pi settings（pi 配置目录的 `settings.json`）
// - api_key（单家）→ pi credential store（同目录的 `auth.json`）；空串 = 清除该家存量的 API key 凭据
//
// 绝不写入项目文件（项目目录内的 `.pi/` 同样不参与：settings 实例 projectTrusted=false）。

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { Hono } from "hono";
import type { AuthInteraction } from "@earendil-works/pi-ai";
import { CredentialSynchronizationError, type ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  configFileGetResSchema,
  configFilePutReqSchema,
  configFilePutResSchema,
  settingsLlmGetResSchema,
  settingsLlmPutReqSchema,
  settingsLlmPutResSchema,
  settingsPiDirPutReqSchema,
  settingsPiDirResSchema,
  settingsPromptsPutReqSchema,
  settingsPromptsResSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { writeTextAtomic } from "@whispering233/ai-editor-db";
import type { ConfigFileName } from "@whispering233/ai-editor-shared/schemas";
import { BUILTIN_PROMPTS } from "@whispering233/ai-editor-agent";
import { MAX_PROMPT_OVERRIDE_CHARS } from "@whispering233/ai-editor-shared";
import { disposeProjectRuntime, hasActiveStream } from "../chat-runtime.js";
import { readPromptsConfig, writePromptsConfig } from "../prompts-config.js";
import { parseJsonBody } from "../json-body.js";
import { getCurrentProject } from "../project-context.js";
import { HttpError, okParsed } from "../middleware/error.js";
import {
  DEFAULT_PI_AGENT_DIR,
  applyPiConfigChange,
  backupModelsConfig,
  checkConfigFileText,
  configFilePath,
  isConfigFileName,
  resolvePiAgentDir,
  writeConfiguredAgentDir,
} from "../pi-agent-dir.js";
import {
  PI_DEFAULT_THINKING_LEVEL,
  getModelRuntime,
  getSettingsManager,
  reloadModelRuntime,
  resolveActiveSelection,
} from "../model-runtime.js";

/** 设置路由（挂载于 /api/v1/settings） */
export const settingsRoutes = new Hono();

/** 错误信息文本（不泄露凭据内容：pi 的错误只含 provider id/原因） */
function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// GET /api/v1/settings/llm —— provider 目录 + 认证状态 + 激活模型（凭据明文永不回传）
settingsRoutes.get("/llm", async (c) => {
  const modelRuntime = await getModelRuntime();
  const settings = getSettingsManager();
  // 本地重载（不联网）：外部编辑 models.json / 环境变量变化在下次读取即可见
  await reloadModelRuntime(modelRuntime);

  const selection = await resolveActiveSelection(modelRuntime, settings);

  const payload = {
    // 未配置任何模型 → 空串（前端展示「未配置」引导）
    provider: selection?.provider ?? "",
    model: selection?.modelId ?? "",
    thinkingLevel: settings.getDefaultThinkingLevel() ?? PI_DEFAULT_THINKING_LEVEL,
    // 全量 provider（含未配置认证者）：设置页需要展示并引导录入 key
    providers: modelRuntime.getProviders().map((provider) => {
      const status = modelRuntime.getProviderAuthStatus(provider.id);
      return {
        id: provider.id,
        displayName: provider.name,
        authConfigured: status.configured,
        ...(status.source === undefined ? {} : { authSource: status.source }),
        models: modelRuntime.getModels(provider.id).map((model) => ({
          id: model.id,
          provider: model.provider,
          displayName: model.name,
          contextWindow: model.contextWindow,
          maxTokens: model.maxTokens,
          reasoning: model.reasoning,
        })),
      };
    }),
  };
  return okParsed(c, settingsLlmGetResSchema, payload, "GET /settings/llm");
});

/**
 * 解析 PUT 的目标 (provider, model) 对（不变式：model 必须属于目标 provider 目录）。
 * - provider+model 同传：跨 provider 激活（前端恒成对发送）
 * - 只给 model：唯一归属自动定 provider；无归属 / 撞名歧义 → 400
 * - 只给 provider：当前模型必须仍在其目录（防静默改用户选择）
 */
function resolveTargetModel(
  modelRuntime: ModelRuntime,
  input: { provider?: string; model?: string; currentModelId?: string },
): { provider: string; modelId: string } | null {
  const { provider, model, currentModelId } = input;
  if (provider !== undefined && modelRuntime.getProvider(provider) === undefined) {
    throw new HttpError(400, "VALIDATION_ERROR", `未知 provider: ${provider}`);
  }
  const modelIdsOf = (providerId: string): Set<string> =>
    new Set(modelRuntime.getModels(providerId).map((m) => m.id));

  if (model !== undefined) {
    let targetProvider = provider;
    if (targetProvider === undefined) {
      const owners = modelRuntime.getProviders().filter((p) => modelIdsOf(p.id).has(model));
      if (owners.length === 0) {
        throw new HttpError(400, "VALIDATION_ERROR", `模型不在任何 provider 目录: ${model}`);
      }
      if (owners.length > 1) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          `模型在多 provider 目录中存在（撞名），请显式指定 provider: ${owners.map((p) => p.id).join("/")}`,
        );
      }
      targetProvider = owners[0]!.id;
    }
    if (!modelIdsOf(targetProvider).has(model)) {
      const displayName = modelRuntime.getProvider(targetProvider)?.name ?? targetProvider;
      throw new HttpError(400, "VALIDATION_ERROR", `模型 ${model} 不在 provider ${displayName} 目录`);
    }
    return { provider: targetProvider, modelId: model };
  }

  if (provider !== undefined) {
    const current = currentModelId;
    if (current === undefined || current === "") {
      throw new HttpError(400, "VALIDATION_ERROR", `切换 provider 需显式指定 model（当前无激活模型）`);
    }
    if (!modelIdsOf(provider).has(current)) {
      const displayName = modelRuntime.getProvider(provider)?.name ?? provider;
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        `当前模型 ${current} 不在 provider ${displayName} 目录，请显式选择模型`,
      );
    }
    return { provider, modelId: current };
  }

  return null;
}

/**
 * 写入 / 清除单家 API key 凭据（pi credential store）。
 * - 非空 key：走 pi 的 `login("api_key")`——交互式提示由我们不变量地回填本次输入
 *   （pi 会把凭据落盘到 auth.json 并做**本地**凭据同步，不联网）
 * - 空 key：删除该家存量的 api_key 凭据（回到 env 解析）；OAuth 凭据不在此入口删除
 *   （设置页只写 API key，误删会让用户的订阅登录失效）
 */
async function applyApiKey(modelRuntime: ModelRuntime, providerId: string, key: string): Promise<void> {
  if (modelRuntime.getProvider(providerId) === undefined) {
    throw new HttpError(400, "VALIDATION_ERROR", `未知 provider: ${providerId}`);
  }
  const trimmed = key.trim();

  if (trimmed === "") {
    const stored = (await modelRuntime.listCredentials()).find((entry) => entry.providerId === providerId);
    if (stored?.type === "oauth") {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        `${providerId} 当前使用 OAuth 凭据登录，本入口只能清除 API key（请用 pi CLI 管理订阅登录）`,
      );
    }
    await modelRuntime.logout(providerId);
    return;
  }

  // 与清除路径对称：存量 OAuth（订阅登录）不得被一次 API key 写入静默覆盖
  // （pi 每 provider 只存一条凭据；覆盖后用户需用 pi CLI 重新登录才能恢复）
  const existing = (await modelRuntime.listCredentials()).find((entry) => entry.providerId === providerId);
  if (existing?.type === "oauth") {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `${providerId} 当前使用 OAuth 凭据登录，本入口不覆盖订阅登录（请用 pi CLI 管理订阅登录）`,
    );
  }

  const interaction: AuthInteraction = {
    notify: () => {
      // pi 的登录进度提示（终端向）；本入口无 UI，忽略
    },
    prompt: async (prompt) => {
      if (prompt.type === "secret") return trimmed;
      if (prompt.type === "select") {
        const option = prompt.options.find((o) => o.id === "api-key" || o.id === "bearer-token");
        if (option !== undefined) return option.id;
      }
      throw new Error(`${providerId} 需要交互式认证配置，本入口只支持 API key`);
    },
  };

  try {
    await modelRuntime.login(providerId, "api_key", interaction);
  } catch (err) {
    // 凭据已落盘、仅本地状态同步失败：按服务端错误呈现（让用户重试而不是怀疑输入）
    if (err instanceof CredentialSynchronizationError) {
      throw new HttpError(
        500,
        "INTERNAL_ERROR",
        `${providerId} 的凭据已写入，但模型状态同步失败：${messageOf(err)}`,
      );
    }
    throw new HttpError(400, "VALIDATION_ERROR", `保存 ${providerId} 的 API key 失败：${messageOf(err)}`);
  }
}

// PUT /api/v1/settings/llm —— 写 pi settings（模型/思考强度）+ pi credential store（key）
settingsRoutes.put("/llm", async (c) => {
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR（含 fields）
  const data = await parseJsonBody(c, settingsLlmPutReqSchema);
  const { provider, model, thinking_level, api_key } = data;

  const modelRuntime = await getModelRuntime();
  const settings = getSettingsManager();
  // 本地重载（不联网）：PUT 与 GET 看到同一份目录（外部编辑 models.json 后直接 PUT 模型也能校验通过）
  await reloadModelRuntime(modelRuntime);

  // ---- 凭据（独立于模型切换：只保存 key 不改激活模型） ----
  if (api_key !== undefined) {
    await applyApiKey(modelRuntime, api_key.provider, api_key.key);
  }

  // ---- 激活模型（provider + model 成对；缺省按当前激活模型消歧） ----
  if (provider !== undefined || model !== undefined) {
    const selection = await resolveActiveSelection(modelRuntime, settings);
    const target = resolveTargetModel(modelRuntime, {
      provider,
      model,
      currentModelId: selection?.modelId,
    });
    if (target !== null) settings.setDefaultModelAndProvider(target.provider, target.modelId);
  }

  if (thinking_level !== undefined) settings.setDefaultThinkingLevel(thinking_level);

  return okParsed(c, settingsLlmPutResSchema, { saved: true }, "PUT /settings/llm");
});

// =============================================================================
// 本机配置文件（`docs/api/90-api-settings.md`「本机配置文件」）
//
// 两个资源、职责不重叠：
// - `GET/PUT /pi/dir`：pi 配置目录（`~/.ai-editor/pi.json` 的 `agentDir`；改完**立即生效**）
// - `GET/PUT /config-file/:name`：4 份配置文件的整份文本（含明文凭据——只在本机回环端点回传）
//
// `name` 一律走 shared `CONFIG_FILE_NAMES` 白名单 → 绝对路径映射表：**永不拼接客户端传入值**。
// =============================================================================

/** 生效目录 + 缺省目录（`GET` 与 `PUT` 同形） */
function piDirPayload(): { dir: string; defaultDir: string } {
  return { dir: resolvePiAgentDir(), defaultDir: DEFAULT_PI_AGENT_DIR };
}

settingsRoutes.get("/pi/dir", (c) =>
  okParsed(c, settingsPiDirResSchema, piDirPayload(), "GET /settings/pi/dir"),
);

// PUT /api/v1/settings/pi/dir —— 写 pi.json 并立即生效（在途对话拒绝：换目录会重建会话运行时）
settingsRoutes.put("/pi/dir", async (c) => {
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR
  const data = await parseJsonBody(c, settingsPiDirPutReqSchema);
  const dir = data.dir.trim();
  if (dir === "" || !isAbsolute(dir)) {
    // 相对路径会让 pi 把凭据写到 cwd（备份包/共享目录里）——必须在写盘前拒绝
    throw new HttpError(400, "VALIDATION_ERROR", "pi 配置目录必须是绝对路径");
  }
  const project = getCurrentProject();
  if (project !== null && hasActiveStream(project.root)) {
    throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再改配置目录");
  }
  writeConfiguredAgentDir(dir);
  applyPiConfigChange(dir);
  return okParsed(c, settingsPiDirResSchema, piDirPayload(), "PUT /settings/pi/dir");
});

/**
 * `GET/PUT /settings/prompts` 的响应载荷（两处同形：写后回读，前端据此更新来源徽标）。
 * `builtin` 只能由服务端下发（客户端拿不到 agent 包），`maxChars` 与 zod 校验同值（数值单源）。
 */
function promptsPayload() {
  const state = readPromptsConfig();
  return {
    enabled: state.enabled,
    fileStatus: state.fileStatus,
    ...(state.error === undefined ? {} : { error: state.error }),
    maxChars: MAX_PROMPT_OVERRIDE_CHARS,
    builtin: BUILTIN_PROMPTS,
    prompts: state.prompts,
  };
}

// GET /api/v1/settings/prompts —— 三份内核提示词的内置原文 + 当前覆盖（无需打开项目）
settingsRoutes.get("/prompts", (c) => {
  return okParsed(c, settingsPromptsResSchema, promptsPayload(), "GET /settings/prompts");
});

// PUT /api/v1/settings/prompts —— 整份写入覆盖文件并立即生效（下一轮装配重读）
settingsRoutes.put("/prompts", async (c) => {
  // 空 body / 非法 JSON / 未知键 / 超限 → 400 VALIDATION_ERROR（zod 在解析层拦）
  const data = await parseJsonBody(c, settingsPromptsPutReqSchema);
  const project = getCurrentProject();
  if (project !== null && hasActiveStream(project.root)) {
    throw new HttpError(409, "CHAT_BUSY", "当前项目有进行中的对话，等它结束后再改提示词");
  }
  try {
    writePromptsConfig({ enabled: data.enabled, prompts: data.prompts });
  } catch (err) {
    // normalizePrompts 的上限兜底（zod 已拦一次；这里防「绕过路由直接调」的错误外泄成 500）
    if (err instanceof RangeError) throw new HttpError(400, "VALIDATION_ERROR", err.message);
    throw err;
  }
  // 释放当前项目运行时：下一轮对话重建时重读覆盖（会话里的旧提示词由 pi 的 sections 补丁替换）。
  // 注意这是**有意**的连带效果：在途流已被上面的 409 挡住，未确认提案随运行时释放一起作废。
  disposeProjectRuntime();
  return okParsed(c, settingsPromptsResSchema, promptsPayload(), "PUT /settings/prompts");
});

/** `:name` 白名单校验（不在 shared 枚举内 → 400，绝不进入路径拼接） */
function requireConfigFileName(raw: string): ConfigFileName {
  if (!isConfigFileName(raw)) throw new HttpError(400, "VALIDATION_ERROR", `不支持的文件名：${raw}`);
  return raw;
}

// GET /api/v1/settings/config-file/:name —— 整份文本（不存在 → exists:false + 空文本）
settingsRoutes.get("/config-file/:name", (c) => {
  const name = requireConfigFileName(c.req.param("name"));
  const path = configFilePath(name);
  const exists = existsSync(path);
  return okParsed(
    c,
    configFileGetResSchema,
    { name, exists, content: exists ? readFileSync(path, "utf8") : "" },
    "GET /settings/config-file/:name",
  );
});

// PUT /api/v1/settings/config-file/:name —— 先按 pi 的读口径校验，再原子写（失败不落盘）
settingsRoutes.put("/config-file/:name", async (c) => {
  const name = requireConfigFileName(c.req.param("name"));
  const data = await parseJsonBody(c, configFilePutReqSchema);
  const content = data.content;
  const invalid = checkConfigFileText(name, content);
  if (invalid !== null) throw new HttpError(400, "VALIDATION_ERROR", invalid);

  const path = configFilePath(name);
  if (name === "models.json") {
    // 写入前滚动备份（失败中止保存：主文件暂不动——注释 / 未知键丢了就回不去）
    try {
      backupModelsConfig(path, content);
    } catch (err) {
      throw new HttpError(500, "INTERNAL_ERROR", `models.json.bak 备份失败，已取消保存：${messageOf(err)}`);
    }
  }
  mkdirSync(dirname(path), { recursive: true });
  writeTextAtomic(path, content); // 保用户缩进与注释（models.json 允许注释）
  applyPiConfigChange(); // 目录未变，但 pi 必须重新读文件（凭据 / 模型 / 参数）
  return okParsed(c, configFilePutResSchema, { saved: true }, "PUT /settings/config-file/:name");
});
