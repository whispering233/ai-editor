import type { ServerHandle } from "../index.js";
import { HOST_HEADERS, JSON_HEADERS } from "./http.js";

export interface ApiResult<T> {
  status: number;
  data: T;
  error?: { code: string; message: string; fields?: string[] };
}

async function call<T>(handle: ServerHandle, method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  const res = await handle.app.request(path, {
    method,
    headers: body === undefined ? HOST_HEADERS : JSON_HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json()) as { success: boolean; data: T; error?: ApiResult<T>["error"] };
  return { status: res.status, data: json.data, error: json.error };
}

export function api(handle: ServerHandle) {
  return {
    get: <T = unknown>(path: string) => call<T>(handle, "GET", path),
    post: <T = unknown>(path: string, body?: unknown) => call<T>(handle, "POST", path, body),
    put: <T = unknown>(path: string, body?: unknown) => call<T>(handle, "PUT", path, body),
    patch: <T = unknown>(path: string, body?: unknown) => call<T>(handle, "PATCH", path, body),
    delete: <T = unknown>(path: string, body?: unknown) => call<T>(handle, "DELETE", path, body),
  };
}
