import type { Usage } from "@earendil-works/pi-ai";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import type { ChatUsage } from "@whispering233/ai-editor-shared";

const SUBSCRIPTION_PROVIDER = "kimi-coding";

interface UsageTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
}

export interface SessionUsageOptions {
  isUsingSubscription: (provider: string) => boolean;
}

export function promptTokensOf(usage: Pick<Usage, "input" | "cacheRead" | "cacheWrite">): number {
  return usage.input + usage.cacheRead + usage.cacheWrite;
}

function entryUsage(entry: SessionEntry): Usage | undefined {
  if (entry.type === "usage") return entry.usage;
  if (entry.type === "branch_summary" || entry.type === "compaction") return entry.usage;
  if (entry.type !== "message") return undefined;
  if (entry.message.role === "assistant") return entry.message.usage;
  return entry.message.role === "toolResult" ? entry.message.usage : undefined;
}

function assistantProvider(entry: SessionEntry): string | undefined {
  return entry.type === "message" && entry.message.role === "assistant" ? entry.message.provider : undefined;
}

function addUsage(totals: UsageTotals, usage: Usage): UsageTotals {
  return {
    input: totals.input + usage.input,
    output: totals.output + usage.output,
    cacheRead: totals.cacheRead + usage.cacheRead,
    cacheWrite: totals.cacheWrite + usage.cacheWrite,
    cost: totals.cost + usage.cost.total,
  };
}

export function sessionUsage(entries: readonly SessionEntry[], options: SessionUsageOptions): ChatUsage {
  const totals = entries.reduce<UsageTotals>(
    (acc, entry) => {
      const usage = entryUsage(entry);
      return usage ? addUsage(acc, usage) : acc;
    },
    { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 },
  );
  const promptTokens = promptTokensOf(totals);
  const lastProvider = entries.reduce<string | undefined>((acc, entry) => assistantProvider(entry) ?? acc, undefined);
  return {
    input: totals.input,
    output: totals.output,
    cacheRead: totals.cacheRead,
    cacheWrite: totals.cacheWrite,
    total: totals.input + totals.output + totals.cacheRead + totals.cacheWrite,
    cost: totals.cost,
    ...(promptTokens > 0 ? { cacheHitRate: totals.cacheRead / promptTokens } : {}),
    subscription:
      lastProvider !== undefined &&
      (options.isUsingSubscription(lastProvider) || lastProvider === SUBSCRIPTION_PROVIDER),
  };
}
