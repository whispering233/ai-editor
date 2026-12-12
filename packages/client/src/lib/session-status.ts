import type { ChatContextUsage, ChatSpeed, ChatUsage } from "@whispering233/ai-editor-shared";

export const CONTEXT_WARN_PERCENT = 70;
export const CONTEXT_ERROR_PERCENT = 90;
export const STATUS_NARROW_WIDTH = 420;
export const STATUS_CRAMPED_WIDTH = 340;

export type SessionStatusSegmentKey = "cost" | "speed" | "cache" | "total";

export const STATUS_SEGMENT_ORDER: readonly SessionStatusSegmentKey[] = ["cost", "speed", "cache", "total"];

export const STATUS_HIDE_ORDER: readonly SessionStatusSegmentKey[] = ["total", "cache"];

export interface SessionStatusSegment {
  key: SessionStatusSegmentKey;
  text: string;
}

export interface ContextBarView {
  percent: number | null;
  text: string;
  estimated?: true;
}

export interface SessionStatusView {
  context: ContextBarView | null;
  segments: SessionStatusSegment[];
  title: string;
}

export interface SessionStatusInput {
  contextUsage: ChatContextUsage | null;
  usage: ChatUsage | null;
  speed: ChatSpeed | null;
}

function trimOne(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}

export function compactTokens(value: number): string {
  if (value < 1_000) return `${Math.round(value)}`;
  const k = Math.round(value / 100) / 10;
  if (k < 1_000) return `${trimOne(k)}k`;
  return `${trimOne(Math.round(value / 100_000) / 10)}M`;
}

export function compactCost(usd: number): string {
  const decimals = usd >= 1 ? 2 : usd >= 0.01 ? 3 : 4;
  return `$${usd.toFixed(decimals)}`;
}

export function compactSpeed(tps: number): string {
  return `${tps < 10 ? tps.toFixed(1) : Math.round(tps)} tok/s`;
}

export function contextBarColor(percent: number): "colorError" | "colorWarning" | "colorPrimary" {
  if (percent >= CONTEXT_ERROR_PERCENT) return "colorError";
  if (percent >= CONTEXT_WARN_PERCENT) return "colorWarning";
  return "colorPrimary";
}

export function usageBarView(usage: ChatContextUsage | null): ContextBarView | null {
  if (usage === null) return null;
  const window = compactTokens(usage.contextWindow);
  const mark = usage.estimated === true ? "~" : "";
  if (usage.percent === null || usage.tokens === null) return { percent: null, text: `${mark}? · ${window}` };
  const percent = Math.min(100, Math.max(0, Math.round(usage.percent)));
  const view: ContextBarView = { percent, text: `${mark}${percent}% · ${window}` };
  return usage.estimated === true ? { ...view, estimated: true } : view;
}

function cacheSegmentText(usage: ChatUsage): string | null {
  return usage.cacheHitRate === undefined ? null : `缓存 ${Math.round(usage.cacheHitRate * 100)}%`;
}

function segmentText(key: SessionStatusSegmentKey, input: SessionStatusInput): string | null {
  const { usage, speed } = input;
  switch (key) {
    case "cost":
      return usage !== null && usage.cost > 0 ? compactCost(usage.cost) : null;
    case "speed":
      return speed === null ? null : compactSpeed(speed.tps);
    case "cache":
      return usage === null ? null : cacheSegmentText(usage);
    case "total":
      return usage !== null && usage.total > 0 ? `累计 ${compactTokens(usage.total)}` : null;
  }
}

function contextTitleLine(usage: ChatContextUsage): string {
  const suffix = usage.estimated === true ? "（估算，非 provider 上报）" : "";
  if (usage.tokens === null) return `上下文占用：未知（窗口 ${usage.contextWindow} tokens）${suffix}`;
  return `上下文占用：${usage.tokens} / ${usage.contextWindow} tokens${suffix}`;
}

function titleLines(input: SessionStatusInput): string[] {
  const { contextUsage, usage, speed } = input;
  const lines: string[] = [];
  if (contextUsage !== null) lines.push(contextTitleLine(contextUsage));
  if (usage !== null) {
    lines.push(
      `输入 ${usage.input} · 输出 ${usage.output} · 缓存读 ${usage.cacheRead} · 缓存写 ${usage.cacheWrite} · 合计 ${usage.total}`,
    );
    if (usage.cacheHitRate !== undefined) {
      lines.push(
        `缓存命中率：${Math.round(usage.cacheHitRate * 100)}%（分母 = 输入 + 缓存读 + 缓存写）`,
      );
    }
    if (usage.cost > 0) {
      lines.push(`成本：$${usage.cost.toFixed(4)}${usage.subscription ? "（订阅 · 估算）" : ""}`);
    }
  }
  if (speed !== null) {
    const sample = `${speed.outputTokens} tokens / ${(speed.ms / 1000).toFixed(1)}s`;
    lines.push(`速度：${speed.tps.toFixed(1)} tok/s（样本 ${sample}）`);
  }
  return lines;
}

export function sessionStatusView(input: SessionStatusInput): SessionStatusView | null {
  const context = usageBarView(input.contextUsage);
  const segments = STATUS_SEGMENT_ORDER.map((key) => ({ key, text: segmentText(key, input) })).filter(
    (segment): segment is SessionStatusSegment => segment.text !== null,
  );
  if (context === null && segments.length === 0) return null;
  return { context, segments, title: titleLines(input).join("\n") };
}
