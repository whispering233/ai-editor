// 对象判定单源：`isRecord`（排除 null / 数组）+ `asRecord`（失败 → null）。
//
// 为什么单独成文件：同一判定原先在 client / db / server 各写一份（`isRecord` / `isPlainObject` /
// 内联条件），改口径时没有任何一处会报错。反向内联形态（`typeof x !== "object" || …`）尚未收口，
// 反向内联形态（`typeof x !== "object" || x === null || Array.isArray(x)`）散在 shared/db/tools/client，逐文件改成 `if (!isRecord(x))` 即可，不单独立项。
//
// 语义边界：函数按 `typeof` 不算对象；类实例算（字段可索引）。不要把本函数当成「纯数据」校验——
// 它只回答「能不能按对象取键」，不校验原型、可枚举性或字段类型。

/** 纯对象判定：排除 null / 数组；函数（`typeof` 为 "function"）不算 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 读成功时带出同一个对象引用，失败 → null（供「解析 + 取值」一条链的调用点用） */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}
