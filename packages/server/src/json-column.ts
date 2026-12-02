// JSON 列坏值兜底（500）：db 层把非法 JSON 降级成 `null`，而推演会话 / 轮次的 `anchor` / `params`
// 在契约里是**必选对象**——宁可显式报错，也不编一份假值让调用方当真。坏行只可能来自外部改库
// （正常写入路径只序列化合法对象）。
//
// 为什么单独一个文件而不是并进 `json-body.ts`：后者是**请求体**解析的唯一入口（读 body /
// 空体回落 / zod 校验），本模块管的是**已落库的列**。混在一起会让文件名再次名不副实
// （同类债：`middleware/error.ts` 其实是错误与响应包裹的单源，不在中间件链上）。
import { HttpError } from "./middleware/error.js";

/**
 * 断言 JSON 列值非 `null`（db 层对坏 JSON 的降级值）。
 * @param value 已解析的列值；`null` = 坏值
 * @param label 列的中文名（用于 500 文案，如「副大纲锚点」）
 * @param id 行 id（便于定位坏行）
 * @throws HttpError 500 `INTERNAL_ERROR`，文案 `"<label> 损坏（非 JSON 对象）: <id>"`
 */
export function requireJsonColumn<T>(value: T | null, label: string, id: string): T {
  if (value === null) {
    throw new HttpError(500, "INTERNAL_ERROR", `${label} 损坏（非 JSON 对象）: ${id}`);
  }
  return value;
}