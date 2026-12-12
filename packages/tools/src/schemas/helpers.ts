import { Type } from "@earendil-works/pi-ai";

export function stringEnum<const T extends readonly string[]>(values: T) {
  return Type.Unsafe<T[number]>({ type: "string", enum: [...values] });
}

export function freeFormObject(options: { minProperties?: number; description?: string } = {}) {
  const schema: Record<string, unknown> = {
    type: "object",
    additionalProperties: {},
    propertyNames: { type: "string" },
  };
  if (options.minProperties !== undefined) schema.minProperties = options.minProperties;
  if (options.description !== undefined) schema.description = options.description;
  return Type.Unsafe<Record<string, unknown>>(schema);
}
