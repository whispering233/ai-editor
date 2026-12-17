import type { AuthResult } from "@earendil-works/pi-ai";

export const HOST_HEADERS = { host: "127.0.0.1" } as const;

export const TEST_AUTH: AuthResult = { auth: { apiKey: "sk-test" }, source: "DEEPSEEK_API_KEY" };

// SAFETY: 测试夹具重新声明 fetch 签名，返回挂起 Promise（与原 fetch.test.ts / web-search.test.ts 同形）
export const hangingFetch = (async (_url: string, init?: RequestInit) =>
  new Promise((_resolve, reject) => {
    if (init?.signal?.aborted === true) reject(new Error("aborted"));
    else init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
  })) as unknown as typeof fetch;

export const JSON_HEADERS = { ...HOST_HEADERS, "content-type": "application/json" } as const;

export const T0 = "2026-10-01T10:00:00Z";

export interface TestEnvelope {
  status: number;
  contentType: string | null;
  data?: unknown;
  code?: string;
  message?: string;
}

export async function readEnvelope(res: Response): Promise<TestEnvelope> {
  const contentType = res.headers.get("content-type");
  if (contentType?.includes("application/json") !== true) {
    return { status: res.status, contentType };
  }
  const body = (await res.json()) as {
    success?: boolean;
    data?: unknown;
    error?: { code?: string; message?: string };
  };
  return {
    status: res.status,
    contentType,
    data: body.data,
    code: body.error?.code,
    message: body.error?.message,
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
