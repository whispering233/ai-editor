// server：三份内核提示词的覆盖文件（本机级；契约见 `docs/design/20-context.md` §1.1）
//
// **唯一读写 / 解析点**（`docs/design/config.md` §1）：
// - 路径 = `PI_HOME_DIR` 下的 `prompts.json`（不另造第三份 home 解析）。
// - **读**：宽容。文件缺失 → `missing`；坏 JSON / 顶层非对象 / `prompts` 非对象 / 某项非字符串 /
//   `version` 非当前值 / `enabled` 非布尔 → **整份忽略**（回落内置）并报 `invalid` + 可读原因。
//   未知键忽略；空串 / 全空白视为「该项未覆盖」。
// - **写**：归一。`trim` 后为空、或与内置逐字相同 → **不写该键**（= 恢复默认）；超限抛错
//   （路由层 zod 已拦，这层再拦一次防直调）；父目录自动创建 + 原子写。
// - **顶层零 I/O**：路径是常量、真正读写在函数里；函数收 `path` 参数
//   （测试隔离范式同 `pi-agent-dir` 的 `readConfiguredAgentDir(path = …)`，不靠改 HOME）。
// - **不得 import `@whispering233/ai-editor-tools`**：覆盖只能改 system prompt 文本，
//   不能成为工具注册的输入（「AI 不写正文」是工具面的结构性边界）。有源码守卫盯这一条。
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeJsonAtomic } from "@whispering233/ai-editor-db";
import { BUILTIN_PROMPTS, type PromptOverrides } from "@whispering233/ai-editor-agent";
import { MAX_PROMPT_OVERRIDE_CHARS, PROMPT_KEYS } from "@whispering233/ai-editor-shared";
import { piHomeDir } from "./pi-agent-dir.js";

/**
 * 覆盖文件的绝对路径（本机级；与 `pi.json` / `search.json` 同目录）。
 * **调用时求值**（`piHomeDir()`）：路由级测试用 HOME 沙箱即可隔离，不碰真实家目录。
 */
export function promptsConfigPath(): string {
  return join(piHomeDir(), "prompts.json");
}

/** 文件格式版本（读数不等于它 → 整份忽略，前向安全） */
const PROMPTS_FILE_VERSION = 1;

/** 文件读取结果：`ok` 之外一律「整份忽略」（回落内置，不静默用半份） */
export type PromptsFileStatus = "ok" | "missing" | "invalid";

/** 覆盖文件的解析结果（`prompts` 只含真正生效的覆盖项） */
export interface PromptsConfigState {
  /** 总开关（文件缺失 / 无效 → true；false = 忽略覆盖但保留文本） */
  enabled: boolean;
  prompts: PromptOverrides;
  fileStatus: PromptsFileStatus;
  /** `fileStatus = "invalid"` 时的可读原因（可直接展示给用户） */
  error?: string;
}

/** 写侧输入（路由层已按 shared schema 校验；本层做归一与上限兜底） */
export interface PromptsConfigInput {
  enabled: boolean;
  prompts: PromptOverrides;
}

/** 整份忽略时的状态（enabled 按「无覆盖」语义取 true） */
function ignoredState(fileStatus: PromptsFileStatus, error?: string): PromptsConfigState {
  return { enabled: true, prompts: {}, fileStatus, ...(error === undefined ? {} : { error }) };
}

/**
 * 读取并解析覆盖文件（**宽容**：任何结构问题都整份忽略，不抛错）。
 * `prompts` 只收真正生效的项：空串 / 全空白视为未覆盖；未知键忽略（前向兼容）。
 */
export function readPromptsConfig(path: string = promptsConfigPath()): PromptsConfigState {
  if (!existsSync(path)) return ignoredState("missing");

  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return ignoredState("invalid", "文件读取失败（权限或磁盘错误）");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return ignoredState("invalid", "不是合法 JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return ignoredState("invalid", "顶层必须是对象");
  }

  const record = parsed as { version?: unknown; enabled?: unknown; prompts?: unknown };
  if (record.version !== undefined && record.version !== PROMPTS_FILE_VERSION) {
    return ignoredState("invalid", `不支持的 version：${String(record.version)}`);
  }
  if (record.enabled !== undefined && typeof record.enabled !== "boolean") {
    return ignoredState("invalid", "enabled 必须是布尔值");
  }
  if (
    record.prompts !== undefined &&
    (typeof record.prompts !== "object" || record.prompts === null || Array.isArray(record.prompts))
  ) {
    return ignoredState("invalid", "prompts 必须是对象");
  }

  const rawPrompts = (record.prompts ?? {}) as Record<string, unknown>;
  const prompts: PromptOverrides = {};
  for (const key of PROMPT_KEYS) {
    const value = rawPrompts[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return ignoredState("invalid", `prompts.${key} 必须是字符串`);
    if (value.trim() === "") continue; // 空串 = 未覆盖
    prompts[key] = value;
  }

  return { enabled: record.enabled ?? true, prompts, fileStatus: "ok" };
}

/**
 * 写侧归一：`trim` 后为空 / 与内置逐字相同 → 丢弃该键（= 恢复默认）。
 * 超限抛错（错误码由路由层转 400；这里防「绕过路由直接调」）。
 */
export function normalizePrompts(input: PromptsConfigInput): PromptsConfigInput {
  const prompts: PromptOverrides = {};
  for (const key of PROMPT_KEYS) {
    const value = input.prompts[key]?.trim();
    if (value === undefined || value === "") continue;
    if (value.length > MAX_PROMPT_OVERRIDE_CHARS) {
      throw new RangeError(`提示词「${key}」超过 ${MAX_PROMPT_OVERRIDE_CHARS} 字符上限`);
    }
    if (value === BUILTIN_PROMPTS[key]) continue; // 与内置一致 = 不必覆盖（不留「假自定义」快照）
    prompts[key] = value;
  }
  return { enabled: input.enabled, prompts };
}

/**
 * 整份写入（不是合并：请求里没有的键 = 恢复默认）并回读落盘结果。
 * 与 `pi.json` 的「读整份只改本键」不同——`prompts.json` 是本仓自有 schema，没有他方写入者，
 * 未知键在写侧丢弃（见 `20-context.md` §1.1）。
 */
export function writePromptsConfig(input: PromptsConfigInput, path: string = promptsConfigPath()): PromptsConfigState {
  const normalized = normalizePrompts(input);
  const payload = { version: PROMPTS_FILE_VERSION, enabled: normalized.enabled, prompts: normalized.prompts };
  mkdirSync(dirname(path), { recursive: true });
  writeJsonAtomic(path, payload);
  return readPromptsConfig(path);
}

/** 装配用覆盖：`enabled = false` 或整份无效 → 空覆盖（全用内置） */
export function readPromptOverrides(path: string = promptsConfigPath()): PromptOverrides {
  const state = readPromptsConfig(path);
  return state.enabled ? state.prompts : {};
}
