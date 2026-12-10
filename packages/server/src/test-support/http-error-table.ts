// 测试装配基座：HTTP 错误协议表（「发一条请求 → 断言错误信封」的用例行）
//
// 只服务「只断言错误信封、不读任何 DB / 文件状态」的用例：这类 `it` 的正文是同一段样板
// （建上下文 → 发请求 → 断言 status / code / message / fields），差异全在数据里。
// 四个期望值**全是必填**：`null` = 原用例没有这条断言（漏写键是编译错误）——助手不做
// 「字段缺了就跳过」，那会让表行悄悄少断一条。请求构造只拼 method / path / body；
// 状态码、错误码、文案、字段名留在行里（DAMP）。
//
// 需要临时目录的行写 `CASE_DIR` 占位（`body: { path: `${CASE_DIR}/book` }`）：每行一个新
// 空目录（已登记清理），同一行两次运行拿不到同一个路径，无法用模块级常量。

import { expect } from "vitest";
import { apiRequest } from "./requests.js";
import { tempDirs } from "./temp.js";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** 请求体：JSON 值（`undefined` = 不带体；字符串里可以写 `CASE_DIR`） */
export type RequestBody = undefined | string | number | boolean | null | RequestBody[] | { [key: string]: RequestBody };

/** 行里可引用的临时目录占位（助手为每行建一个新的空目录） */
export const CASE_DIR = "$caseDir";

/** 一行 = 一条「发请求 → 断言错误信封」的用例 */
export interface HttpErrorCase {
  /** 用例名（由原 `describe` + `it` 标题派生，语义不简写） */
  name: string;
  method: HttpMethod;
  /** 请求路径（含 query；可用 `CASE_DIR`） */
  path: string;
  /** 请求体（`undefined` = 不带体） */
  body: RequestBody;
  /** HTTP 状态码 */
  status: number;
  /** 错误码 */
  code: string;
  /** 文案：字符串 = 精确、正则 = 包含（`/^/` 对应原块的 `expect.any(String)`）、`null` = 原块未断言 */
  message: string | RegExp | null;
  /** 校验失败字段：字符串数组 = 精确键集；`null` = 断言「**没有** `fields` 键」（对应原块的 `toEqual({success:false,error:{code,message}})` 形状）；`"any"` = 原块对 fields 无任何断言 */
  fields: string[] | null | "any";
}

/** 被测 app（Hono 实例或 `ServerHandle.app`：只要 request 形状一致） */
export interface HttpTarget {
  request(path: string, init?: RequestInit): Response | Promise<Response>;
}

/** 把行数据里的 `CASE_DIR` 换成该行的临时目录（字符串值递归替换，其余原样） */
function resolveCaseDir(value: RequestBody, dir: string): RequestBody {
  if (typeof value === "string") return value.split(CASE_DIR).join(dir);
  if (Array.isArray(value)) return value.map((item) => resolveCaseDir(item, dir));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveCaseDir(item, dir)]));
  }
  return value;
}

/** 发一行请求并断言错误信封（四个期望值全查） */
export async function expectHttpError(target: HttpTarget, row: HttpErrorCase): Promise<void> {
  const dir = tempDirs().make();
  const res = await target.request(
    row.path.split(CASE_DIR).join(dir),
    apiRequest(row.method, row.body === undefined ? undefined : resolveCaseDir(row.body, dir)),
  );
  const body = (await res.json()) as { success: boolean; error: { code: string; message: string; fields?: string[] } };
  expect(res.status, row.name).toBe(row.status);
  expect(body.success, row.name).toBe(false);
  expect(body.error.code, row.name).toBe(row.code);
  if (typeof row.message === "string") expect(body.error.message, row.name).toBe(row.message);
  else if (row.message !== null) expect(body.error.message, row.name).toMatch(row.message);
  if (Array.isArray(row.fields)) expect(body.error.fields, row.name).toEqual(row.fields);
  else if (row.fields === null) expect("fields" in body.error, row.name).toBe(false);
}
