import { HttpError } from "./middleware/error.js";

export function requireJsonColumn<T>(value: T | null, label: string, id: string): T {
  if (value === null) {
    throw new HttpError(500, "INTERNAL_ERROR", `${label} 损坏（非 JSON 对象）: ${id}`);
  }
  return value;
}