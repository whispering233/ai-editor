import type { ToolContext } from "../context.js";
import type { Proposal } from "../proposal/types.js";

export type ExecutorResult = { id?: string; duplicated?: boolean } & Record<string, unknown>;

export type ExecutorFn = (ctx: ToolContext, proposal: Proposal) => ExecutorResult;

function invalidArg(key: string): never {
  throw new Error(`执行参数缺失或非法: ${key}`);
}

export function requireString(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  if (typeof v !== "string" || v === "") invalidArg(key);
  return v;
}

export function requireRecord(args: Record<string, unknown>, key: string): Record<string, unknown> {
  const v = args[key];
  if (typeof v !== "object" || v === null || Array.isArray(v)) invalidArg(key);
  return v as Record<string, unknown>;
}

export function optionalRecord(args: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const v = args[key];
  if (v === undefined) return undefined;
  return requireRecord(args, key);
}

export function requireArray(args: Record<string, unknown>, key: string): unknown[] {
  const v = args[key];
  if (!Array.isArray(v)) invalidArg(key);
  return v;
}

export function requireNumber(args: Record<string, unknown>, key: string): number {
  const v = args[key];
  if (typeof v !== "number" || Number.isNaN(v)) invalidArg(key);
  return v;
}

export function paginateText(
  sourceText: string,
  args: { offset?: number; max_chars?: number },
  limits: { defaultChars: number; maxChars: number },
): { char_count: number; offset: number; returned_chars: number; text: string; truncated: boolean } {
  const offset = args.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error(`offset 必须为非负整数: ${String(args.offset)}`);
  }
  const maxChars = Math.min(limits.maxChars, Math.max(1, Math.trunc(args.max_chars ?? limits.defaultChars)));
  const slice = sourceText.slice(offset, offset + maxChars);
  const truncated = offset + slice.length < sourceText.length;
  const text = truncated ? `${slice}\n\n（已截断，可用 offset=${offset + slice.length} 继续读取）` : slice;
  return { char_count: sourceText.length, offset, returned_chars: slice.length, text, truncated };
}

export function snippetText(text: string, query: string, windowChars: number): string {
  const at = Math.max(0, text.toLowerCase().indexOf(query.toLowerCase()));
  const start = Math.max(0, at - windowChars);
  const end = Math.min(text.length, at + query.length + windowChars);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}
