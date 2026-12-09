// 测试装配基座：公共请求头与响应信封
//
// 来源校验只认 host ∈ {127.0.0.1, localhost, ::1}（不校验端口），所以 `HOST_HEADERS` 给裸
// host 就够；`T0` 是各用例写 created_at/updated_at 的固定时刻（断言里的时间比较都基于它）。
// `readEnvelope` 只解析、不断言——断言留在用例里（DAMP）。

export const HOST_HEADERS = { host: "127.0.0.1" } as const;

export const JSON_HEADERS = { ...HOST_HEADERS, "content-type": "application/json" } as const;

/** 固定时刻：用例写 created_at / updated_at 用 */
export const T0 = "2026-10-01T10:00:00Z";

export interface TestEnvelope {
  status: number;
  contentType: string | null;
  /** 成功信封的 data（非 JSON 响应时为 undefined） */
  data?: unknown;
  /** 失败信封的 error.code / error.message */
  code?: string;
  message?: string;
}

/** 解析 `{success, data|error}` 信封（非 JSON 响应只回状态码与 content-type） */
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
