// server：请求体 / 查询参数的解析唯一入口（路由层不再各写一遍「读 body → 空回落 → safeParse → throw」）
//
// 只有三件事，且只在这里做一次：
// 1. `parseJsonBody`：读 JSON body（`c.req.text()` → 空回落 / `JSON.parse`）+ 按 schema 校验
// 2. `parseQuery`：读查询串（`c.req.query()`，值恒为 `string`）
// 3. 校验失败一律 `throw` ZodError——由 `middleware/error.ts` 的 `errorHandler` 统一转
//    400 `VALIDATION_ERROR`（含 `fields`）。路由层不得自行拼校验错误响应，也不得吞掉错因。
//
// **空 body 与坏 JSON 是两件事（2026-12）**：空 body（含纯空白）按 `emptyAs` 回落；
// JSON 语法非法是**入参错误** → 抛 ZodError（400），不再被当成空 body 静默放行，也不落 500。
// 用 ZodError（而不是自制错误类）是为了保住 `parseBackupBody` 的「备份请求体非法:」前缀与
// 全站统一的 `fields` 形状。
//
// **为什么不用 `hono/validator`**：它的形态是 `validator("json", schema)`，校验失败时**自己**
// `c.json(..., 400)`（钩子可改），等于把「错误响应形状」的决定权从 `errorHandler` 挪进各路由；
// 它也表达不了「空 body 视为 `{}`」（`cloud/pull`、`cloud/push`、`cloud/import-book`、
// `project/backup` 的契约是「不带 body 也成功」）；而「读 body + 通用空回落」本身也不是校验。
// 本模块只抛 ZodError，错误形状仍然单源。
//
// **命名不用 `parseBody`**：hono 自带 `c.req.parseBody()`（multipart/form-data），
// `routes/project.ts` 的导入端点正在用它——同名会让「这次读的是 JSON 还是 multipart」变模糊。
import type { Context } from "hono";
import { ZodRealError, type z, type ZodTypeAny } from "zod";

/** 空 body / 非法 JSON 时的回落值：默认 `"null"`（交给 schema 报 400）；`"object"` = `{}`
 *  （字段全可选的端点：空 body 视为「不改」，必须成功） */
type EmptyBodyFallback = "null" | "object";

/** 语法错误文案（测试与 `parseBackupBody` 的前缀拼接共用这一句） */
export const INVALID_JSON_BODY_MESSAGE = "请求体不是合法 JSON";

/** 读 JSON body 并按 schema 校验；失败抛 ZodError（→ errorHandler 400 VALIDATION_ERROR） */
export async function parseJsonBody<S extends ZodTypeAny>(
  c: Context,
  schema: S,
  options?: { emptyAs?: EmptyBodyFallback },
): Promise<z.output<S>> {
  const text = await c.req.text();
  let raw: unknown;
  if (text.trim() === "") {
    raw = options?.emptyAs === "object" ? {} : null;
  } else {
    try {
      raw = JSON.parse(text);
    } catch {
      // path 为空 = body 级错误（与 zod 顶层 issue 同形）。
      // **必须是 ZodRealError**：`new ZodError(issues)` 的实例不是 `Error`（Zod 4 的基类由 $constructor 构造），
      // Hono compose 只在 `err instanceof Error` 时才交给 onError，否则直接重抛。
      throw new ZodRealError([{ code: "custom", path: [], message: INVALID_JSON_BODY_MESSAGE }]);
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw parsed.error;
  return parsed.data;
}

/** 读查询串并按 schema 校验；失败抛 ZodError（→ errorHandler 400 VALIDATION_ERROR） */
export function parseQuery<S extends ZodTypeAny>(c: Context, schema: S): z.output<S> {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw parsed.error;
  return parsed.data;
}
