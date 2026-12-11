// 对象判定单源：`isRecord`（排除 null / 数组）+ `asRecord`（失败 → null）。单独成文件的理由：同一判定原先在 client / db / server 各写一份，改口径时没有任何一处会报错。语义边界：按 `typeof` 函数不算对象、类实例算；它只回答「能不能按对象取键」，**不**校验原型 / 可枚举性 / 字段类型。

/** 纯对象判定：排除 null / 数组；函数（`typeof` 为 "function"）不算 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 读成功时带出同一个对象引用，失败 → null（供「解析 + 取值」一条链的调用点用） */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}
