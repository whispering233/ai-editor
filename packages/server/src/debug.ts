// 服务端调试日志层（**唯一来源** = `<创作根>/.ai-editor/config.json` 的 `debug` 段；口径见 docs/design/config.md §2）
// 四个类别（chat / request / usage / http）：enabled=false 或缺失 → 全关；categories 缺失 → 全部类别，未知名忽略（前向兼容）。
// 无创作根 / 文件不存在 / 非法 JSON / 结构不符 → 全关（**不阻断启动**）。关闭时零开销：`debugLog` 短路由早退，调用方**必须**在高频路径无条件调用、无需自己加 if 守卫。
// 可重复调用（每次重置快照）是给测试的：临时目录写配置进配置态，`initDebugConfig(undefined)` 回全关态。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_CONFIG_RELATIVE_PATH } from "./root-config.js";

/** 四类别清单（isCategoryEnabled 判定依据；新增类别在此扩展） */
export const DEBUG_CATEGORIES = ["chat", "request", "usage", "http"] as const;

/** 调试类别（细粒度开关；debugLog 第一参） */
export type DebugCategory = (typeof DEBUG_CATEGORIES)[number];

/** 配置文件结构（宽松解析：debug/enabled/categories 均可选，缺省语义见 loadDebugConfigFile） */
interface DebugConfigFile {
  debug?: { enabled?: boolean; categories?: string[] };
}

// 模块内配置状态（initDebugConfig 每次调用重置快照——测试可重复进入/退出配置态）
let configEnabled = false; // 配置 enabled（仅 true 开；缺失/非布尔 = false → 全关）
let configCategories: ReadonlySet<DebugCategory> | null = null; // null = 全部类别

/** 读取并解析 `<projectRoot>/.ai-editor/config.json`（结构与宽容口径见 docs/design/config.md §2）；任何失败 → null（调用方按全关处理）。
 * `enabled` 缺失或非布尔 → false；`categories` 缺失 → null（全部类别），数组则只保留已知类别（未知名忽略，前向兼容）。 */
function loadDebugConfigFile(
  projectRoot: string,
): { enabled: boolean; categories: ReadonlySet<DebugCategory> | null } | null {
  let raw: string;
  try {
    raw = readFileSync(join(projectRoot, ROOT_CONFIG_RELATIVE_PATH), "utf8");
  } catch {
    return null; // 文件不存在 / 读取失败
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null; // 非法 JSON
  }
  if (typeof parsed !== "object" || parsed === null) return null; // 顶层非对象 → 结构不符
  const debug = (parsed as DebugConfigFile).debug;
  if (typeof debug !== "object" || debug === null) return null; // debug 非对象 → 结构不符
  const enabled = debug.enabled === true; // 缺失/非布尔一律 false（全关）
  let categories: ReadonlySet<DebugCategory> | null = null;
  if (debug.categories !== undefined) {
    if (!Array.isArray(debug.categories)) return null; // 非数组 → 结构不符
    const known = new Set<DebugCategory>();
    for (const name of debug.categories) {
      if (typeof name === "string" && (DEBUG_CATEGORIES as readonly string[]).includes(name)) {
        known.add(name as DebugCategory);
      }
    }
    categories = known;
  }
  return { enabled, categories };
}

/** 初始化调试配置（**启动时一次**，`startServer(projectRoot)` 注入创作根；口径见 docs/design/config.md §2）：读成功 → 配置生效（**唯一来源**），失败 → **全关**（不阻断启动）。
 * `projectRoot` 缺省 = 全关（测试重置用）；每次调用重置快照——运行中改配置文件不生效（热加载 YAGNI）。 */
export function initDebugConfig(projectRoot?: string): void {
  const loaded = projectRoot !== undefined ? loadDebugConfigFile(projectRoot) : null;
  configEnabled = loaded?.enabled ?? false;
  configCategories = loaded?.categories ?? null;
}

/** 类别开关（纯配置判定，见 docs/design/config.md §2）：总开关关 → false；`categories === null` = 全部类别。 */
export function isCategoryEnabled(cat: DebugCategory): boolean {
  if (!configEnabled) return false;
  return configCategories === null || configCategories.has(cat);
}

/** 调试日志输出（类别 + 前缀，类别与输出前缀解耦）：类别未开启时**零开销早退**（不拼接参数、不调用 console.debug）；输出走 console.debug（stderr 通道），hono/logger 走 console.log（stdout）——两类日志分通道，便于 shell 按需过滤。 */
export function debugLog(cat: DebugCategory, prefix: string, ...args: unknown[]): void {
  if (!isCategoryEnabled(cat)) return;
  console.debug(`[${prefix}]`, ...args);
}
