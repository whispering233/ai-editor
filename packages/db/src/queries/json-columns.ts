// JSON 列防御解析（**唯一实现**，调用点只钉本列兜底值：对象列 `?? {}` 或 `?? null`、数组列 `?? []`——见 AGENTS.md「数据库」）。
// 这些列是 **text 模式**（`tables.ts` 不用 drizzle `mode:'json'`）：坏 JSON 直接 `JSON.parse` 会打挂**整表**查询，单条坏行不得拖垮其余行；`json_extract` 另需 `json_valid` 守卫。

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
