import { formatChars } from "./writing-stats";

export const TYPING_ACTIVE_GAP_MS = 10_000;
export const MIN_RATE_WINDOW_MS = 5_000;

export interface WritingSessionNumbers {
  chars: number;
  typingMs: number;
  lastEditAt: number | null;
}

export function applyActivity(
  state: WritingSessionNumbers,
  delta: number,
  now: number,
): WritingSessionNumbers {
  const gap = state.lastEditAt === null ? null : now - state.lastEditAt;
  const typingMs =
    gap !== null && gap >= 0 && gap <= TYPING_ACTIVE_GAP_MS ? state.typingMs + gap : state.typingMs;
  return { chars: state.chars + Math.max(0, delta), typingMs, lastEditAt: now };
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor((totalSeconds % 3600) / 60))}:${pad(
    totalSeconds % 60,
  )}`;
}

export function formatRate(chars: number, typingMs: number): string {
  if (typingMs < MIN_RATE_WINDOW_MS) return "—";
  return formatChars(Math.round(chars / (typingMs / 3_600_000)));
}