export const TOOL_RESULT_MAX_TOKENS = 20000;

export function estimateTokens(text: string): number {
  let ascii = 0;
  let wide = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) < 128) ascii++;
    else wide++;
  }
  return Math.ceil(ascii / 4) + wide;
}

export function stringifyToolResult(result: unknown): string {
  if (typeof result === "string") return result;
  try {
    const json = JSON.stringify(result);
    return json === undefined ? String(result) : json;
  } catch {
    return String(result);
  }
}

function cutToTokenBudget(text: string, maxTokens: number): string {
  let tokens = 0;
  for (let i = 0; i < text.length; i++) {
    tokens += text.charCodeAt(i) < 128 ? 0.25 : 1;
    if (tokens > maxTokens) return text.slice(0, i);
  }
  return text;
}

export function truncateToolResultText(text: string, maxTokens: number = TOOL_RESULT_MAX_TOKENS): string {
  const tokens = estimateTokens(text);
  if (tokens <= maxTokens) return text;
  const head = cutToTokenBudget(text, maxTokens);
  return `${head}\n\n[工具结果已截断：原始约 ${tokens} tokens，超出单条上限 ${maxTokens} tokens，当前数据不完整。请缩小查询范围或分页获取后重试。]`;
}
