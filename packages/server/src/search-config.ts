import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AuthResult } from "@earendil-works/pi-ai";

export const SEARCH_CONFIG_PATH = join(homedir(), ".ai-editor", "search.json");

export const MISSING_SEARCH_KEY_MESSAGE =
  "未配置搜索凭据：设置 → 高级（search.json 的 apiKey）——搜索 / 网页抓取目前仅接入 DeepSeek";

export function readSearchApiKey(path: string = SEARCH_CONFIG_PATH): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const key = (parsed as { apiKey?: unknown }).apiKey;
    return typeof key === "string" && key.trim() !== "" ? key : null;
  } catch {
    return null;
  }
}

export async function resolveSearchAuth(path: string = SEARCH_CONFIG_PATH): Promise<AuthResult | undefined> {
  const apiKey = readSearchApiKey(path);
  return apiKey === null ? undefined : { auth: { apiKey }, source: "search.json" };
}
