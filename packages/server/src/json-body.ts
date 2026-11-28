// server：请求体 / 查询参数的解析唯一入口（路由层不再各写一遍「读 body → 空回落 → safeParse → throw」）
//
// 只有三件事，且只在这里做一次：
// 1. `parseJsonBody`：读 JSON body（`c.req.json()`）+ 空 body / 非法 JSON 的回落（由 `emptyAs` 显式表达）
// 2. `parseQuery`：读查询串（`c.req.query()`，值恒为 `string`）
// 3. 校验失败一律 `throw` ZodError——由 `middleware/error.ts` 的 `errorHandler` 统一转
//    400 `VALIDATION_ERROR`（含 `fields`）。路由层不得自行拼校验错误响应，也不得吞掉错因。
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
import type { z, ZodTypeAny } from "zod";

/** 空 body / 非法 JSON 时的回落值：默认 `"null"`（交给 schema 报 400）；`"object"` = `{}`
 *  （字段全可选的端点：空 body 视为「不改」，必须成功） */
export type EmptyBodyFallback = "null" | "object";

/** 读 JSON body 并按 schema 校验；失败抛 ZodError（→ errorHandler 400 VALIDATION_ERROR） */
export async function parseJsonBody<S extends ZodTypeAny>(
  c: Context,
  schema: S,
  options?: { emptyAs?: EmptyBodyFallback },
): Promise<z.output<S>> {
  const raw = await c.req.json().catch(() => (options?.emptyAs === "object" ? {} : null));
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
