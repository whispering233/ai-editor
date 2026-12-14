import type { SettingsProviderInfo } from "./api";

interface ProviderIconEntry {
  symbol: string;
  color: boolean;
}

const PROVIDER_ICONS: Record<string, ProviderIconEntry> = {
  anthropic: { symbol: "anthropic", color: false },
  openai: { symbol: "openai", color: false },
  "openai-codex": { symbol: "openai", color: false },
  google: { symbol: "google", color: true },
  "google-ai-ultra": { symbol: "google", color: true },
  "google-vertex": { symbol: "google", color: true },
  "ant-ling": { symbol: "antgroup", color: true },
  deepseek: { symbol: "deepseek", color: true },
  groq: { symbol: "groq", color: false },
  mistral: { symbol: "mistral", color: true },
  moonshotai: { symbol: "moonshot", color: false },
  "moonshotai-cn": { symbol: "moonshot", color: false },
  moonshot: { symbol: "moonshot", color: false },
  minimax: { symbol: "minimax", color: true },
  "minimax-cn": { symbol: "minimax", color: true },
  fireworks: { symbol: "fireworks", color: true },
  huggingface: { symbol: "huggingface", color: true },
  cerebras: { symbol: "cerebras", color: true },
  openrouter: { symbol: "openrouter", color: false },
  xai: { symbol: "xai", color: false },
  "cloudflare-ai-gateway": { symbol: "cloudflare", color: true },
  "cloudflare-workers-ai": { symbol: "cloudflare", color: true },
  "vercel-ai-gateway": { symbol: "vercel", color: false },
  "github-copilot": { symbol: "githubcopilot", color: false },
  "amazon-bedrock": { symbol: "aws", color: true },
  azure: { symbol: "azure", color: true },
  "kimi-coding": { symbol: "kimi", color: true },
  nvidia: { symbol: "nvidia", color: true },
  opencode: { symbol: "opencode", color: false },
  "opencode-go": { symbol: "opencode", color: false },
  qwen: { symbol: "qwen", color: true },
  "qwen-token-plan": { symbol: "qwen", color: true },
  "qwen-token-plan-cn": { symbol: "qwen", color: true },
  "qwen-token-plan-individual": { symbol: "qwen", color: true },
  "qwen-token-plan-individual-cn": { symbol: "qwen", color: true },
  xiaomi: { symbol: "xiaomimimo", color: false },
  "xiaomi-token-plan-ams": { symbol: "xiaomimimo", color: false },
  "xiaomi-token-plan-cn": { symbol: "xiaomimimo", color: false },
  "xiaomi-token-plan-sgp": { symbol: "xiaomimimo", color: false },
  zai: { symbol: "zai", color: false },
  "zai-coding-cn": { symbol: "zai", color: false },
  zhipu: { symbol: "zhipu", color: true },
  cohere: { symbol: "cohere", color: true },
  perplexity: { symbol: "perplexity", color: true },
  together: { symbol: "together", color: true },
  grok: { symbol: "grok", color: false },
};

export function providerIcon(id: string): ProviderIconEntry | null {
  return PROVIDER_ICONS[id] ?? null;
}

export const PROVIDER_ICON_SYMBOLS: readonly string[] = [
  ...new Set(Object.values(PROVIDER_ICONS).map((entry) => entry.symbol)),
];

const AUTH_SOURCE_LABELS: Record<string, string> = {
  stored: "auth.json 已保存",
  environment: "环境变量",
  runtime: "运行时注入",
  models_json_key: "models.json 配置",
  models_json_command: "models.json 命令",
  fallback: "内置回退",
};

export function authSourceLabel(source: string | undefined): string | null {
  if (source === undefined || source === "") return null;
  return AUTH_SOURCE_LABELS[source] ?? source;
}

export function credentialLabel(provider: {
  authConfigured: boolean;
  authSource?: string;
}): string {
  if (!provider.authConfigured) return "凭证：未配置";
  const source = authSourceLabel(provider.authSource);
  return source === null ? "凭证：已配置" : `凭证：已配置（来源：${source}）`;
}

export function navProviderIds(
  providers: readonly SettingsProviderInfo[],
  activeProviderId: string,
  pickedProviderId: string | null,
): string[] {
  return providers
    .filter(
      (p) =>
        p.authConfigured || p.id === activeProviderId || p.id === pickedProviderId,
    )
    .map((p) => p.id);
}

export function unconfiguredProviders(
  providers: readonly SettingsProviderInfo[],
  query: string,
): SettingsProviderInfo[] {
  const needle = query.trim().toLowerCase();
  return providers.filter((p) => {
    if (p.authConfigured) return false;
    if (needle === "") return true;
    return p.displayName.toLowerCase().includes(needle) || p.id.toLowerCase().includes(needle);
  });
}
