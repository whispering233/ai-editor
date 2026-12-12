import type { AuthResult } from "@earendil-works/pi-ai";

export type AuthResolver = (providerId: string) => Promise<AuthResult | undefined>;

export function describeError(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { cause?: { code?: unknown } }).cause?.code;
    return typeof code === "string" && code !== "" ? `${err.message}（${code}）` : err.message;
  }
  return String(err);
}

export function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}
