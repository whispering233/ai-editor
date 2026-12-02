// JSON 列防御解析（**唯一实现**）：`data` / `metadata` / `anchor` / `params` / `feedback` /
// `changes` / `candidates` / `chapters` 等 JSON 文本列的行映射统一走这里。
//
// 为什么必须单源：这些列是 **text 模式**（`tables.ts` 不用 drizzle `mode:'json'`），
// 坏 JSON（手改库 / 异常写入 / 断电截断）若直接 `JSON.parse` 抛错，会打挂**整表**查询——
// 单条坏行不得拖垮其余行。防御实现散成多份时，「数组该不该当对象」这类判断必然各写一套
// （历史上 `entities.data` 就把 `[]` 当成了对象）。
//
// 兜底值按**列语义**定，调用点决定，本模块只提供两种形状：
// - 对象列 → `null`（调用点按需 `?? {}`，如 `entities.data` 的字段按空对象呈现）
// - 数组列 → `[]`
//
// SQL 侧另有一道闸：凡 `json_extract` 必须包 `json_valid` 守卫（见 `queries/entity.ts`）。

/** 对象列：非法 JSON / 非字符串 / 数组 / null → `null` */
export function parseJsonObjectColumn<T extends object = Record<string, unknown>>(
  value: unknown,
): T | null {
  if (typeof value !== "string" || value === "") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

/** 数组列：非法 JSON / 非字符串 / 非数组 → `[]`（空数组而非 null：调用方一律按可迭代处理） */
export function parseJsonArrayColumn<T>(value: unknown): T[] {
  if (typeof value !== "string" || value === "") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}
