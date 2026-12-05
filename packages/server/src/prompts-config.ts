// server：内核提示词的**书级**覆盖文件（契约见 `docs/design/20-context.md` §1.1）
//
// **唯一解析点**（`docs/design/config.md` §3 / `docs/db/40-db-files.md`）：
// - 路径 = `<工作区>/prompts.json`（与 `AGENTS.md` 同款可选项目文件；随包、严格镜像）。
// - **读**：宽容。文件缺失 → `missing`；坏 JSON / 顶层非对象 / `prompts` 非对象 / 某项非字符串 /
//   `version` 非当前值 / `enabled` 非布尔 → **整份忽略**（回落内置）并报 `invalid` + 可读原因。
//   未知键忽略；空串 / 全空白视为「该项未覆盖」；**本书不适用**的键（`PROMPT_KEYS_BY_KIND`）忽略。
//   坏文件**不阻塞开书**——它是可选数据，不是 `project.json` 那种身份文件。
// - **写**：归一。`trim` 后为空、或与内置逐字相同 → **不写该键**（= 恢复默认）；超限抛错
//   （路由层 zod 已拦，这层再拦一次防直调）；父目录不建（工作区根必然存在）；
//   **归一后一份覆盖也不剩 → 删掉文件**（回到 `missing`：空文件会白白进包、点亮 dirty）。
// - **顶层零 I/O**：路径由调用方传根目录拼；函数收 `root` / `kind` 参数（测试用临时目录）。
// - **不得 import `@whispering233/ai-editor-tools`**：覆盖只能改 system prompt 文本，
//   不能成为工具注册的输入（「AI 不写正文」是工具面的结构性边界）。有源码守卫盯这一条。
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { writeJsonAtomic } from "@whispering233/ai-editor-db";
import { BUILTIN_PROMPTS, type PromptOverrides } from "@whispering233/ai-editor-agent";
import {
  MAX_PROMPT_OVERRIDE_CHARS,
  PROMPT_KEYS_BY_KIND,
  type PromptKey,
  type WorkspaceKind,
} from "@whispering233/ai-editor-shared";
import { PROMPTS_FILE_NAME } from "@whispering233/ai-editor-shared/schemas";
import { piHomeDir } from "./pi-agent-dir.js";
export { PROMPTS_FILE_NAME };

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

/** 书级覆盖文件的绝对路径 */
export function bookPromptsPath(root: string): string {
  return join(root, PROMPTS_FILE_NAME);
}

/** 该书适用的提示词键（唯一派生点：shared `PROMPT_KEYS_BY_KIND`） */
export function promptKeysFor(kind: WorkspaceKind): readonly PromptKey[] {
  return PROMPT_KEYS_BY_KIND[kind];
}

/** 整份忽略时的状态（enabled 按「无覆盖」语义取 true） */
function ignoredState(fileStatus: PromptsFileStatus, error?: string): PromptsConfigState {
  return { enabled: true, prompts: {}, fileStatus, ...(error === undefined ? {} : { error }) };
}

/**
 * 读取并解析覆盖文件（**宽容**：任何结构问题都整份忽略，不抛错）。
 * `prompts` 只收真正生效的项：空串 / 全空白视为未覆盖；未知键与本书不适用的键忽略（前向兼容）。
 */
function parsePromptsFile(path: string, keys: readonly PromptKey[]): PromptsConfigState {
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
  // 只遍历本书适用的键：越界键在读侧静默忽略（手编 / 旧文件都不炸），不把整份判坏
  for (const key of keys) {
    const value = rawPrompts[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return ignoredState("invalid", `prompts.${key} 必须是字符串`);
    if (value.trim() === "") continue; // 空串 = 未覆盖
    prompts[key] = value;
  }

  return { enabled: record.enabled ?? true, prompts, fileStatus: "ok" };
}

/** 读取书级覆盖（`kind` 决定适用键集） */
export function readBookPrompts(root: string, kind: WorkspaceKind): PromptsConfigState {
  return parsePromptsFile(bookPromptsPath(root), promptKeysFor(kind));
}

/**
 * 写侧归一：`trim` 后为空 / 与内置逐字相同 → 丢弃该键（= 恢复默认）。
 * 超限抛错（错误码由路由层转 400；这里防「绕过路由直接调」）。
 * 只处理本书适用的键——越界键由路由层 400 拦截，这里再丢一次是防御。
 */
export function normalizePrompts(input: PromptsConfigInput, keys: readonly PromptKey[]): PromptsConfigInput {
  const prompts: PromptOverrides = {};
  for (const key of keys) {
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
 * **归一后没有任何覆盖 → 删除文件**（`missing`）：文件是我们自己的产物，没有覆盖就没有它。
 */
export function writeBookPrompts(
  root: string,
  input: PromptsConfigInput,
  kind: WorkspaceKind,
): PromptsConfigState {
  const keys = promptKeysFor(kind);
  const normalized = normalizePrompts(input, keys);
  const path = bookPromptsPath(root);
  if (Object.keys(normalized.prompts).length === 0) {
    try {
      unlinkSync(path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    return ignoredState("missing");
  }
  const payload = { version: PROMPTS_FILE_VERSION, enabled: normalized.enabled, prompts: normalized.prompts };
  writeJsonAtomic(path, payload);
  return parsePromptsFile(path, keys);
}

/** 装配用覆盖：`enabled = false` 或整份无效 → 空覆盖（全用内置） */
export function readBookPromptOverrides(root: string, kind: WorkspaceKind): PromptOverrides {
  const state = readBookPrompts(root, kind);
  return state.enabled ? state.prompts : {};
}

/**
 * 旧本机覆盖（`~/.ai-editor/prompts.json`，**已退役、只读**）：只返回本书适用、非空、
 * 且与当前内置不同的文本——与写侧归一同口径（导入的是一份「真覆盖」，不是内置快照）。
 * 不返回 `enabled`：旧文件的停用是「那台机器上暂时关掉」的调试态，不是内容。
 */
export function readLegacyPrompts(
  kind: WorkspaceKind,
  path: string = join(piHomeDir(), PROMPTS_FILE_NAME),
): PromptOverrides {
  const state = parsePromptsFile(path, promptKeysFor(kind));
  const prompts: PromptOverrides = {};
  for (const key of promptKeysFor(kind)) {
    const value = state.prompts[key]?.trim();
    if (value === undefined || value === "") continue;
    if (value === BUILTIN_PROMPTS[key]) continue;
    prompts[key] = value;
  }
  return prompts;
}
