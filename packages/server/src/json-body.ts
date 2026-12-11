// 请求体 / 查询参数的解析唯一入口：parseJsonBody（读 body + 空回落 + schema 校验）/ parseQuery；失败一律 throw ZodError，由 errorHandler 统一转 400 VALIDATION_ERROR（路由层不得自拼校验错误响应）。
// 坏 JSON 必须抛 ZodRealError（Zod 4 里只有它是 Error，否则 Hono 重抛、400 变未处理异常）；不用 hono/validator（它会自己 c.json 400）；空 body 与坏 JSON 是两件事见 docs/api/api-public.md §基础。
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
      // path 为空 = body 级错误（与 zod 顶层 issue 同形）。**必须是 ZodRealError**：`new ZodError(issues)` 的实例
      // 不是 `Error`（Zod 4 的基类由 $constructor 构造），Hono compose 只在 `err instanceof Error` 时才交给 onError。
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
