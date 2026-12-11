// server：块文档 `content` 的入参浅校验（章正文 `routes/manuscript.ts` 与参考资料 `routes/entity.ts` 共用）：只判「JSON.parse 后是不是块数组」，
// 块内部结构归 shared `blocksToPlainMd` 容错投影（**坏块不得落库**，两份端点**同码同文案** 400 `VALIDATION_ERROR`，见 docs/api/110-api-manuscript.md §载荷）。
import { HttpError } from "./middleware/error.js";
import { isBlockArray } from "@whispering233/ai-editor-shared";

/** 浅校验 content：JSON.parse 后必须是块数组（shared `isBlockArray`：非 null 对象数组），否则 400 VALIDATION_ERROR */
export function parseBlockContent(content: string): unknown[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new HttpError(400, "VALIDATION_ERROR", "content 必须是块数组 JSON 字符串");
  }
  if (!isBlockArray(parsed)) {
    throw new HttpError(400, "VALIDATION_ERROR", "content 必须是块数组 JSON 字符串");
  }
  return parsed;
}
