export const FIND_SHORTCUT_KEY = "f";

export const FIND_MAX_MATCHES = 500;

export const FIND_MAX_QUERY_CHARS = 100;

export interface FindMatch {
  from: number;
  to: number;
}

type ClosestTarget = { closest(selector: string): object | null };

export function isEditorTarget(target?: ClosestTarget | null): boolean {
  return target?.closest(".bn-container") != null;
}

export interface FindKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target?: ClosestTarget | null;
}

export function isFindShortcut(e: FindKeyEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
  if (e.key.toLowerCase() !== FIND_SHORTCUT_KEY) return false;
  return isEditorTarget(e.target);
}

export function clampQuery(raw: string): string {
  return raw.length > FIND_MAX_QUERY_CHARS ? raw.slice(0, FIND_MAX_QUERY_CHARS) : raw;
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findMatches(
  text: string,
  query: string,
  options: { caseSensitive?: boolean } = {},
): FindMatch[] {
  if (query === "" || text === "") return [];
  const re = new RegExp(escapeRegExp(query), options.caseSensitive === true ? "g" : "gi");
  const out: FindMatch[] = [];
  let hit: RegExpExecArray | null = re.exec(text);
  while (hit !== null) {
    out.push({ from: hit.index, to: hit.index + hit[0].length });
    if (out.length >= FIND_MAX_MATCHES) break;
    if (hit[0].length === 0) re.lastIndex += 1;
    hit = re.exec(text);
  }
  return out;
}

export function nextMatchIndex(current: number, total: number, direction: 1 | -1): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) return direction === 1 ? 0 : total - 1;
  return (current + direction + total) % total;
}
