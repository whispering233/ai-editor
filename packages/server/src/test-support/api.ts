import type { Hono } from "hono";
import type { ServerHandle } from "../index.js";
import { HOST_HEADERS, JSON_HEADERS } from "./http.js";

export interface ApiResult<T> {
  status: number;
  success: boolean;
  data: T;
  error?: { code: string; message: string; fields?: string[] };
}

type ApiTarget = ServerHandle | Hono;

function appOf(target: ApiTarget): Hono {
  return "app" in target ? target.app : target;
}

async function call<T>(target: ApiTarget, method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  const res = await appOf(target).request(path, {
    method,
    headers: body === undefined ? HOST_HEADERS : JSON_HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json()) as { success: boolean; data: T; error?: ApiResult<T>["error"] };
  return { status: res.status, success: json.success, data: json.data, error: json.error };
}

export function api(target: ApiTarget) {
  return {
    get: <T = unknown>(path: string) => call<T>(target, "GET", path),
    post: <T = unknown>(path: string, body?: unknown) => call<T>(target, "POST", path, body),
    put: <T = unknown>(path: string, body?: unknown) => call<T>(target, "PUT", path, body),
    patch: <T = unknown>(path: string, body?: unknown) => call<T>(target, "PATCH", path, body),
    delete: <T = unknown>(path: string, body?: unknown) => call<T>(target, "DELETE", path, body),
  };
}
