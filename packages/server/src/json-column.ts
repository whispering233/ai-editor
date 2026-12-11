// JSON 列坏值兜底（500）：db 层把非法 JSON 降级成 `null`，而推演会话 / 轮次的 `anchor` / `params` 在契约里是**必选对象**——宁可显式报错，也不编假值。
// 与 `json-body.ts`（**请求体**解析的**唯一入口**，坏 JSON → 400）不是同一层（`middleware/error.ts` 的 `okParsed` 是响应自检的**单源**，同样不在中间件链上）；损坏文案见 docs/api/api-public.md §响应自检与坏值兜底。
import { HttpError } from "./middleware/error.js";

/** 断言 JSON 列值非 `null`（db 层对坏 JSON 的降级值；口径见 docs/api/api-public.md §响应自检与坏值兜底）：失败 → 500 `INTERNAL_ERROR`。
 * 文案 `"<label> 损坏（非 JSON 对象）: <id>"`——`label` = 列的中文名、`id` = 行 id，两个占位符都不能少。 */
export function requireJsonColumn<T>(value: T | null, label: string, id: string): T {
  if (value === null) {
    throw new HttpError(500, "INTERNAL_ERROR", `${label} 损坏（非 JSON 对象）: ${id}`);
  }
  return value;
}