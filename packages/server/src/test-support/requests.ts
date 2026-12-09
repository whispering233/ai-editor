// 测试装配基座：一次请求的「同一串步骤」（方法 + 来源头 + JSON 序列化）
//
// 只拼 `RequestInit`，不发请求、不断言：路径、状态码、信封字段名、键集与文案期望值都留在用例里
// （DAMP——搬进助手会让「改字段名」这类回归变成改一行助手后全绿）。
// 来源头恒带（`HOST_HEADERS`）；只有带 body 时才加 content-type 并 `JSON.stringify`，
// 与各用例原先「无 body 的请求只带来源头、有 body 的再加 content-type」的口径一致。

import { HOST_HEADERS, JSON_HEADERS } from "./http.js";

/** 构造请求 init：`body === undefined` = 不带体（GET / DELETE / 无体 POST） */
export function apiRequest(method: string, body?: unknown): RequestInit {
  return body === undefined
    ? { method, headers: HOST_HEADERS }
    : { method, headers: JSON_HEADERS, body: JSON.stringify(body) };
}
