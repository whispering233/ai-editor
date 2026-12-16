export const HOST_HEADERS = { host: "127.0.0.1" } as const;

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
