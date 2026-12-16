import { validationError } from "./middleware/error.js";
import { isBlockArray } from "@whispering233/ai-editor-shared";

export function parseBlockContent(content: string): unknown[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw validationError("content 必须是块数组 JSON 字符串");
  }
  if (!isBlockArray(parsed)) {
    throw validationError("content 必须是块数组 JSON 字符串");
  }
  return parsed;
}
