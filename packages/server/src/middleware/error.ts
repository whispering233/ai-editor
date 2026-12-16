import { ZodError } from "zod";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Context, ErrorHandler } from "hono";
import type { ErrorCode } from "@whispering233/ai-editor-shared";

export const SERVER_ERROR_CODES = [
  "INTERNAL_ERROR",
  "FORBIDDEN",
  "NOT_FOUND",
  "NO_PROJECT_OPEN",
  "PROJECT_ALREADY_EXISTS",
  "LLM_API_KEY_MISSING",
  "CLOUD_NOT_CONFIGURED",
  "CLOUD_AUTH_FAILED",
  "CLOUD_UNREACHABLE",
  "CLOUD_QUOTA_EXCEEDED",
  "CLOUD_CONFLICT",
  "CLOUD_BACKUP_TOO_LARGE",
  "CLOUD_FILE_NOT_FOUND",
] as const;
export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];

export type ApiErrorCode = ErrorCode | ServerErrorCode;

function ok<T>(data: T): { success: true; data: T } {
  return { success: true, data };
}

export interface ResponseSchema {
  safeParse: (
    input: unknown,
  ) =>
    | { success: true; data: unknown }
    | { success: false; error: { message: string } };
}

export function okParsed(
  c: Context,
  schema: ResponseSchema,
  payload: unknown,
  label: string,
  status?: ContentfulStatusCode,
): Response {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw internalError(`${label} 响应不符合契约: ${result.error.message}`);
  }
  return status === undefined ? c.json(ok(payload)) : c.json(ok(payload), status);
}

export function okShared<T = never>(payload: NoInfer<T>): { success: true; data: T } {
  return { success: true, data: payload as T };
}

export function fail(
  code: ApiErrorCode,
  message: string,
  fields?: string[],
): { success: false; error: { code: ApiErrorCode; message: string; fields?: string[] } } {
  return { success: false, error: { code, message, ...(fields ? { fields } : {}) } };
}

export class HttpError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: ApiErrorCode;
  readonly upstreamStatus?: number;
  constructor(status: ContentfulStatusCode, code: ApiErrorCode, message: string, upstreamStatus?: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    if (upstreamStatus !== undefined) this.upstreamStatus = upstreamStatus;
  }
}

export function validationError(message: string): HttpError {
  return new HttpError(400, "VALIDATION_ERROR", message);
}

export function internalError(message: string): HttpError {
  return new HttpError(500, "INTERNAL_ERROR", message);
}

export function errorHandler(): ErrorHandler {
  return (err, c) => {
    if (err instanceof HttpError) {
      return c.json(fail(err.code, err.message), err.status);
    }
    if (err instanceof ZodError) {
      const fields = err.issues.map((issue) => issue.path.join("."));
      return c.json(
        fail("VALIDATION_ERROR", err.issues[0]?.message ?? "参数校验失败", fields),
        400,
      );
    }
    console.error("[server] 未处理异常:", err);
    return c.json(fail("INTERNAL_ERROR", err instanceof Error ? err.message : "服务器内部错误"), 500);
  };
}
