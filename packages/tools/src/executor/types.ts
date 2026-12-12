import type { ToolContext } from "../context.js";
import type { Proposal } from "../proposal/types.js";

export type ExecutorResult = { id?: string; duplicated?: boolean } & Record<string, unknown>;

export type ExecutorFn = (ctx: ToolContext, proposal: Proposal) => ExecutorResult;

export function requireString(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  if (typeof v !== "string" || v === "") {
    throw new Error(`执行参数缺失或非法: ${key}`);
  }
  return v;
}

export function requireRecord(args: Record<string, unknown>, key: string): Record<string, unknown> {
  const v = args[key];
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new Error(`执行参数缺失或非法: ${key}`);
  }
  return v as Record<string, unknown>;
}

export function optionalRecord(args: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const v = args[key];
  if (v === undefined) return undefined;
  return requireRecord(args, key);
}

export function requireArray(args: Record<string, unknown>, key: string): unknown[] {
  const v = args[key];
  if (!Array.isArray(v)) {
    throw new Error(`执行参数缺失或非法: ${key}`);
  }
  return v;
}

export function requireNumber(args: Record<string, unknown>, key: string): number {
  const v = args[key];
  if (typeof v !== "number" || Number.isNaN(v)) {
    throw new Error(`执行参数缺失或非法: ${key}`);
  }
  return v;
}
