import {
  INLINE_SUGGESTION_AUTO_COOLDOWN_MS,
  INLINE_SUGGESTION_BEFORE_CHARS,
  isCompletionOverflow,
  trimCompletionText,
} from "@whispering233/ai-editor-shared";

export function isInlineSuggestionTrigger(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
}): boolean {
  if (event.isComposing === true) return false;
  if (!(event.ctrlKey || event.metaKey)) return false;
  if (event.altKey || event.shiftKey) return false;
  return event.key === "Enter";
}

export function clampBeforeCursor(text: string): string {
  if (text.length <= INLINE_SUGGESTION_BEFORE_CHARS) return text;
  return text.slice(text.length - INLINE_SUGGESTION_BEFORE_CHARS);
}

export interface InlineSuggestionRequestBody {
  message: string;
  context: { completion: { chapter_id: string; before_cursor: string } };
}

export function buildInlineSuggestionBody(chapterId: string, beforeCursor: string): InlineSuggestionRequestBody {
  return {
    message: "接着写",
    context: { completion: { chapter_id: chapterId, before_cursor: clampBeforeCursor(beforeCursor) } },
  };
}

export interface SuggestionAccumulator {
  push(delta: string): { text: string; abort: boolean };
  readonly raw: string;
}

export function createSuggestionAccumulator(): SuggestionAccumulator {
  let raw = "";
  return {
    push(delta) {
      raw += delta;
      return { text: trimCompletionText(raw), abort: isCompletionOverflow(raw) };
    },
    get raw() {
      return raw;
    },
  };
}

export function textDeltaOfFrame(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const update = (data as { assistantMessageEvent?: unknown }).assistantMessageEvent;
  if (typeof update !== "object" || update === null) return null;
  const { type, delta } = update as { type?: unknown; delta?: unknown };
  if (type !== "text_delta") return null;
  return typeof delta === "string" ? delta : null;
}

export function acceptableSuggestion(raw: string): string | null {
  const text = trimCompletionText(raw);
  return text === "" ? null : text;
}

export interface AutoTriggerState {
  enabled: boolean;
  auto: boolean;
  focusMode: boolean;
  composing: boolean;
  hasSelection: boolean;
  now: number;
  lastAutoAt: number;
  lastAutoPos: number;
  pos: number;
}

export function shouldAutoTrigger(state: AutoTriggerState): boolean {
  if (!state.enabled || !state.auto || state.focusMode) return false;
  if (state.composing || state.hasSelection) return false;
  if (state.lastAutoAt !== 0 && state.now - state.lastAutoAt < INLINE_SUGGESTION_AUTO_COOLDOWN_MS) return false;
  return state.pos !== state.lastAutoPos;
}

export function consumeAcceptance(
  remaining: number,
  delta: number,
): { countable: number; remaining: number } {
  if (remaining <= 0 || delta <= 0) return { countable: delta, remaining };
  const used = Math.min(remaining, delta);
  return { countable: delta - used, remaining: remaining - used };
}
