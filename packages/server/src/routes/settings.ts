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
} from "@whispering233/ai-editor-shared/schemas";
import { writeTextAtomic } from "@whispering233/ai-editor-db";
import type { ConfigFileName } from "@whispering233/ai-editor-shared/schemas";
import { hasActiveStream } from "../chat-runtime.js";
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

export const settingsRoutes = new Hono();

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

settingsRoutes.get("/llm", async (c) => {
  const modelRuntime = await getModelRuntime();
  const settings = getSettingsManager();
  await reloadModelRuntime(modelRuntime);

  const selection = await resolveActiveSelection(modelRuntime, settings);

  const payload = {
    provider: selection?.provider ?? "",
    model: selection?.modelId ?? "",
    thinkingLevel: settings.getDefaultThinkingLevel() ?? PI_DEFAULT_THINKING_LEVEL,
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

settingsRoutes.put("/llm", async (c) => {
  const data = await parseJsonBody(c, settingsLlmPutReqSchema);
  const { provider, model, thinking_level, api_key } = data;

  const modelRuntime = await getModelRuntime();
  const settings = getSettingsManager();
  await reloadModelRuntime(modelRuntime);

  if (api_key !== undefined) {
    await applyApiKey(modelRuntime, api_key.provider, api_key.key);
  }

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

function piDirPayload(): { dir: string; defaultDir: string } {
  return { dir: resolvePiAgentDir(), defaultDir: DEFAULT_PI_AGENT_DIR };
}

settingsRoutes.get("/pi/dir", (c) =>
  okParsed(c, settingsPiDirResSchema, piDirPayload(), "GET /settings/pi/dir"),
);

settingsRoutes.put("/pi/dir", async (c) => {
  const data = await parseJsonBody(c, settingsPiDirPutReqSchema);
  const dir = data.dir.trim();
  if (dir === "" || !isAbsolute(dir)) {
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

function requireConfigFileName(raw: string): ConfigFileName {
  if (!isConfigFileName(raw)) throw new HttpError(400, "VALIDATION_ERROR", `不支持的文件名：${raw}`);
  return raw;
}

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

settingsRoutes.put("/config-file/:name", async (c) => {
  const name = requireConfigFileName(c.req.param("name"));
  const data = await parseJsonBody(c, configFilePutReqSchema);
  const content = data.content;
  const invalid = checkConfigFileText(name, content);
  if (invalid !== null) throw new HttpError(400, "VALIDATION_ERROR", invalid);

  const path = configFilePath(name);
  if (name === "models.json") {
    try {
      backupModelsConfig(path, content);
    } catch (err) {
      throw new HttpError(500, "INTERNAL_ERROR", `models.json.bak 备份失败，已取消保存：${messageOf(err)}`);
    }
  }
  mkdirSync(dirname(path), { recursive: true });
  writeTextAtomic(path, content);
  applyPiConfigChange();
  return okParsed(c, configFilePutResSchema, { saved: true }, "PUT /settings/config-file/:name");
});
