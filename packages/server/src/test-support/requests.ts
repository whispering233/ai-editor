import { HOST_HEADERS, JSON_HEADERS } from "./http.js";

export function apiRequest(method: string, body?: unknown): RequestInit {
  return body === undefined
    ? { method, headers: HOST_HEADERS }
    : { method, headers: JSON_HEADERS, body: JSON.stringify(body) };
}
