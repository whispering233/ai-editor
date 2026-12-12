const COMMENT_PATTERN = /"(?:\\.|[^"\\])*"|\/\/[^\n]*/g;

const TRAILING_COMMA_PATTERN = /"(?:\\.|[^"\\])*"|,(\s*[}\]])/g;

function stripJsonc(input: string): { text: string; losses: number } {
  let losses = 0;
  const text = input
    .replace(COMMENT_PATTERN, (m) => {
      if (m[0] === '"') return m;
      losses += 1;
      return "";
    })
    .replace(TRAILING_COMMA_PATTERN, (m, tail: string | undefined) => {
      if (tail === undefined) return m[0] === '"' ? m : "";
      losses += 1;
      return tail;
    });
  return { text, losses };
}

export function stripJsonComments(input: string): string {
  return stripJsonc(input).text;
}

export function countJsoncLosses(input: string): number {
  return stripJsonc(input).losses;
}

export type JsoncParseResult = { ok: true; value: unknown } | { ok: false; reason: string };

export function parseJsonc(text: string): JsoncParseResult {
  try {
    return { ok: true, value: JSON.parse(stripJsonComments(text.replace(/^\uFEFF/, ""))) };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}