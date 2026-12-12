import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT_CONFIG_RELATIVE_PATH } from "./root-config.js";

export const DEBUG_CATEGORIES = ["chat", "request", "usage", "http"] as const;

export type DebugCategory = (typeof DEBUG_CATEGORIES)[number];

interface DebugConfigFile {
  debug?: { enabled?: boolean; categories?: string[] };
}

let configEnabled = false;
let configCategories: ReadonlySet<DebugCategory> | null = null;

function loadDebugConfigFile(
  projectRoot: string,
): { enabled: boolean; categories: ReadonlySet<DebugCategory> | null } | null {
  let raw: string;
  try {
    raw = readFileSync(join(projectRoot, ROOT_CONFIG_RELATIVE_PATH), "utf8");
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const debug = (parsed as DebugConfigFile).debug;
  if (typeof debug !== "object" || debug === null) return null;
  const enabled = debug.enabled === true;
  let categories: ReadonlySet<DebugCategory> | null = null;
  if (debug.categories !== undefined) {
    if (!Array.isArray(debug.categories)) return null;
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

export function initDebugConfig(projectRoot?: string): void {
  const loaded = projectRoot !== undefined ? loadDebugConfigFile(projectRoot) : null;
  configEnabled = loaded?.enabled ?? false;
  configCategories = loaded?.categories ?? null;
}

export function isCategoryEnabled(cat: DebugCategory): boolean {
  if (!configEnabled) return false;
  return configCategories === null || configCategories.has(cat);
}

export function debugLog(cat: DebugCategory, prefix: string, ...args: unknown[]): void {
  if (!isCategoryEnabled(cat)) return;
  console.debug(`[${prefix}]`, ...args);
}
