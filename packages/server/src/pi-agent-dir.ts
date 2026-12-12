import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { writeJsonAtomic, writeTextAtomic } from "@whispering233/ai-editor-db";
import { isRecord, stripJsonComments } from "@whispering233/ai-editor-shared";
import { CONFIG_FILE_NAMES, searchConfigFileSchema, type ConfigFileName } from "@whispering233/ai-editor-shared/schemas";
import { disposeProjectRuntime } from "./chat-runtime.js";
import { applyHttpProxySettings, configureHttpDispatcher } from "./http-dispatcher.js";
import { getSettingsManager, resetModelRuntime } from "./model-runtime.js";
import { SEARCH_CONFIG_PATH } from "./search-config.js";

const ENV_PI_AGENT_DIR = "PI_CODING_AGENT_DIR";

export function piHomeDir(): string {
  return join(homedir(), ".ai-editor");
}

export const PI_HOME_DIR = piHomeDir();

export const PI_CONFIG_PATH = join(PI_HOME_DIR, "pi.json");

export const DEFAULT_PI_AGENT_DIR = join(PI_HOME_DIR, "pi-agent");

const AGENT_DIR_KEY = "agentDir";

function readConfig(path: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (isRecord(parsed)) {
      return parsed;
    }
  } catch {
  }
  return {};
}

export function readConfiguredAgentDir(path: string = PI_CONFIG_PATH): string | null {
  const value = readConfig(path)[AGENT_DIR_KEY];
  return typeof value === "string" && value.trim() !== "" && isAbsolute(value) ? value : null;
}

export function resolvePiAgentDir(path: string = PI_CONFIG_PATH): string {
  return readConfiguredAgentDir(path) ?? DEFAULT_PI_AGENT_DIR;
}

export function writeConfiguredAgentDir(dir: string, path: string = PI_CONFIG_PATH): void {
  const next = { ...readConfig(path), [AGENT_DIR_KEY]: dir };
  mkdirSync(dirname(path), { recursive: true });
  writeJsonAtomic(path, next);
}

export function initPiAgentDir(override?: string): string {
  const dir = override === undefined ? resolvePiAgentDir() : override;
  process.env[ENV_PI_AGENT_DIR] = dir;
  return dir;
}

export function applyPiConfigChange(override?: string): void {
  initPiAgentDir(override);
  resetModelRuntime();
  disposeProjectRuntime();
  const settings = getSettingsManager();
  applyHttpProxySettings(settings.getGlobalSettings().httpProxy);
  configureHttpDispatcher(settings.getHttpIdleTimeoutMs());
}

export function isConfigFileName(value: string): value is ConfigFileName {
  return (CONFIG_FILE_NAMES as readonly string[]).includes(value);
}

export function configFilePath(name: ConfigFileName): string {
  return name === "search.json" ? SEARCH_CONFIG_PATH : join(resolvePiAgentDir(), name);
}

export function backupModelsConfig(configPath: string, content: string): boolean {
  if (!existsSync(configPath)) return false;
  const existing = readFileSync(configPath, "utf8");
  if (existing === content) return false;
  mkdirSync(dirname(configPath), { recursive: true });
  writeTextAtomic(`${configPath}.bak`, existing);
  return true;
}

export function checkConfigFileText(name: ConfigFileName, text: string): string | null {
  const body = text.replace(/^\uFEFF/, "");
  if (body.trim() === "") return null;
  let parsed: unknown;
  try {
    const normalized = name === "models.json" ? stripJsonComments(body) : body;
    parsed = JSON.parse(normalized);
  } catch (err) {
    return `${name} 不是合法 JSON：${err instanceof Error ? err.message : String(err)}`;
  }
  if (name === "search.json") {
    const result = searchConfigFileSchema.safeParse(parsed);
    return result.success
      ? null
      : `search.json 只接受 { "apiKey": "..." }（未知键会被拒绝）：${result.error.issues.map((i) => i.path.join(".") || "顶层").join("、")}`;
  }
  if (!isRecord(parsed)) {
    return `${name} 的顶层必须是 JSON 对象`;
  }
  return null;
}