import type { Context } from "hono";
import { ZodRealError, type z, type ZodTypeAny } from "zod";

type EmptyBodyFallback = "null" | "object";

export const INVALID_JSON_BODY_MESSAGE = "请求体不是合法 JSON";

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
      throw new ZodRealError([{ code: "custom", path: [], message: INVALID_JSON_BODY_MESSAGE }]);
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw parsed.error;
  return parsed.data;
}

export function parseQuery<S extends ZodTypeAny>(c: Context, schema: S): z.output<S> {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw parsed.error;
  return parsed.data;
}
