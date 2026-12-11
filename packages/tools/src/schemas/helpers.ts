// 工具参数 schema 共用 helper（形状对齐旧 zod `toJSONSchema()` 输出，模型-facing schema 逐字不变）：`Type.Enum` / `Type.Record` 产出的形状与旧 zod 不同（缺 `type` / 用 `patternProperties`），本文件用 `Type.Unsafe` 产出旧形状（降低 OpenAI 兼容端点对少见形态的拒绝风险）；`Type.Unsafe` 不带 TypeBox Kind 标记 ⇒ pi 的 `validateToolArguments` 走纯 JSON Schema 路径（`coerceWithJsonSchema` + `Compile`），与 registry 校验入口一致。

import { Type } from "@earendil-works/pi-ai";

/** 字符串枚举：产出 `{"type":"string","enum":[...]}`，并保留字面量联合类型推导 */
export function stringEnum<const T extends readonly string[]>(values: T) {
  return Type.Unsafe<T[number]>({ type: "string", enum: [...values] });
}

/** 自由形态对象（data / patches / metadata）：任意字符串键 + 任意值；可选 `minProperties`（拒绝空对象）、`description`（模型可见说明） */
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
