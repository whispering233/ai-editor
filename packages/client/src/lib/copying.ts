import { isRecord } from "@whispering233/ai-editor-shared";

export const COPY_STORAGE_PREFIX = "ai-editor:copy:";

export const COPY_TWO_COLUMN_MIN_WIDTH = 560;
export const COPY_TWO_COLUMN_MIN_HEIGHT = 360;

export type CopySampleStatus = "未开始" | "抄写中" | "已完成";

export interface CopySampleRecord {
  pos: number;
  total: number;
  counted: string;
  completions: number;
  finished: boolean;
}

export interface CopyStoreData {
  days: Record<string, number>;
  completions: number;
  samples: Record<string, CopySampleRecord>;
}

export interface CopyTranscriptCell {
  char: string;
  index: number | null;
}

export interface CopyTranscriptBlock {
  cells: CopyTranscriptCell[];
}

export interface CopyTranscriptData {
  chars: string[];
  blocks: CopyTranscriptBlock[];
}

export type CopyCharStatus = "pending" | "correct" | "current" | "wrong";

export interface CopyRenderRun {
  status: CopyCharStatus | "plain";
  text: string;
}

export interface CopySessionState {
  total: number;
  pos: number;
  counted: string;
  wrong: Record<number, string>;
  finished: boolean;
  completions: number;
  startedAt: number | null;
  endedAt: number | null;
  errorCount: number;
  inputCount: number;
  correctCount: number;
}

export interface CopyInputTransition {
  state: CopySessionState;
  dayCharsAdded: number;
  completionsAdded: number;
}

export interface CopyEnsureResult {
  store: CopyStoreData;
  record: CopySampleRecord;
  changed: boolean;
}

export interface CopyStoreSummary {
  todayChars: number;
  totalChars: number;
  completions: number;
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function nonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

export function emptyCopyStore(): CopyStoreData {
  return { days: {}, completions: 0, samples: {} };
}

export function copyStorageKey(projectId: string): string {
  return `${COPY_STORAGE_PREFIX}${projectId}`;
}

export function parseCopyStore(raw: string | null): CopyStoreData {
  if (raw === null) return emptyCopyStore();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyCopyStore();
  }
  if (!isRecord(parsed)) return emptyCopyStore();
  const days: Record<string, number> = {};
  if (isRecord(parsed.days)) {
    for (const [key, value] of Object.entries(parsed.days)) {
      if (!DATE_KEY_PATTERN.test(key)) continue;
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      days[key] = nonNegativeInt(value);
    }
  }
  const samples: Record<string, CopySampleRecord> = {};
  if (isRecord(parsed.samples)) {
    for (const [id, value] of Object.entries(parsed.samples)) {
      if (id === "" || UNSAFE_KEYS.has(id) || !isRecord(value)) continue;
      const total = nonNegativeInt(value.total);
      const pos = Math.min(nonNegativeInt(value.pos), total);
      const counted = typeof value.counted === "string" ? value.counted.slice(0, total) : "";
      samples[id] = {
        pos,
        total,
        counted,
        completions: nonNegativeInt(value.completions),
        finished: value.finished === true,
      };
    }
  }
  return {
    days,
    completions: nonNegativeInt(parsed.completions),
    samples,
  };
}

export function serializeCopyStore(data: CopyStoreData): string {
  return JSON.stringify({
    days: data.days,
    completions: data.completions,
    samples: data.samples,
  });
}

export function isWhitespaceChar(ch: string): boolean {
  return /\s/.test(ch);
}

export function isEffectiveChar(ch: string): boolean {
  return !isWhitespaceChar(ch);
}

export function effectiveChars(text: string): string[] {
  const out: string[] = [];
  for (const ch of Array.from(text)) {
    if (isEffectiveChar(ch)) out.push(ch);
  }
  return out;
}

export function buildCopyTranscript(text: string): CopyTranscriptData {
  const chars: string[] = [];
  const blocks: CopyTranscriptBlock[] = [{ cells: [] }];
  for (const ch of Array.from(text)) {
    if (ch === "\r") continue;
    if (ch === "\n") {
      blocks.push({ cells: [] });
      continue;
    }
    if (isWhitespaceChar(ch)) {
      blocks[blocks.length - 1].cells.push({ char: ch, index: null });
      continue;
    }
    const index = chars.length;
    chars.push(ch);
    blocks[blocks.length - 1].cells.push({ char: ch, index });
  }
  return { chars, blocks };
}

export function countedBit(counted: string, index: number): boolean {
  return index >= 0 && index < counted.length && counted[index] === "1";
}

export function setCountedBit(counted: string, index: number): string {
  if (index < 0) return counted;
  if (index < counted.length && counted[index] === "1") return counted;
  if (index >= counted.length) {
    return `${counted}${"0".repeat(index - counted.length)}1`;
  }
  return `${counted.slice(0, index)}1${counted.slice(index + 1)}`;
}

export function copyCharStatus(
  state: Pick<CopySessionState, "pos" | "wrong">,
  index: number,
  total: number,
): CopyCharStatus {
  if (index < state.pos) return state.wrong[index] === undefined ? "correct" : "wrong";
  if (index === state.pos && state.pos < total) return "current";
  return "pending";
}

export function copyBlockRuns(
  block: CopyTranscriptBlock,
  chars: readonly string[],
  state: Pick<CopySessionState, "pos" | "wrong">,
): CopyRenderRun[] {
  const runs: CopyRenderRun[] = [];
  for (const cell of block.cells) {
    if (cell.index === null) {
      const last = runs[runs.length - 1];
      if (last !== undefined && last.status === "plain") last.text += cell.char;
      else runs.push({ status: "plain", text: cell.char });
      continue;
    }
    const status = copyCharStatus(state, cell.index, chars.length);
    const text = cell.char;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.status === status && status !== "current") last.text += text;
    else runs.push({ status, text });
  }
  return runs;
}

export function copyTypedText(
  state: Pick<CopySessionState, "pos" | "wrong">,
  transcript: CopyTranscriptData,
): string {
  const { chars, blocks } = transcript;
  const total = chars.length;
  const end = Math.min(Math.max(0, state.pos), total);
  if (end <= 0) return "";
  const blockOf: number[] = new Array(total).fill(0);
  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
    for (const cell of blocks[blockIndex].cells) {
      if (cell.index !== null && cell.index < total) blockOf[cell.index] = blockIndex;
    }
  }
  let text = "";
  let lastBlock = blockOf[0];
  for (let index = 0; index < end; index += 1) {
    const blockIndex = blockOf[index];
    if (index > 0 && blockIndex > lastBlock) text += "\n".repeat(blockIndex - lastBlock);
    lastBlock = blockIndex;
    text += state.wrong[index] ?? chars[index] ?? "";
  }
  if (end < total) {
    const nextBlock = blockOf[end];
    if (nextBlock > lastBlock) text += "\n".repeat(nextBlock - lastBlock);
  }
  return text;
}

export function createCopySessionState(
  record: CopySampleRecord,
  chars: readonly string[],
): CopySessionState {
  const total = chars.length;
  const pos = Math.min(nonNegativeInt(record.pos), total);
  const counted = record.counted.slice(0, total);
  const wrong: Record<number, string> = {};
  for (let index = 0; index < pos; index += 1) {
    if (!countedBit(counted, index)) wrong[index] = chars[index] ?? "";
  }
  return {
    total,
    pos,
    counted,
    wrong,
    finished: record.finished === true,
    completions: nonNegativeInt(record.completions),
    startedAt: null,
    endedAt: null,
    errorCount: 0,
    inputCount: 0,
    correctCount: 0,
  };
}

export function copySessionRecord(state: CopySessionState): CopySampleRecord {
  return {
    pos: state.pos,
    total: state.total,
    counted: state.counted,
    completions: state.completions,
    finished: state.finished,
  };
}

export function resetCopySessionState(state: CopySessionState): CopySessionState {
  return {
    ...state,
    pos: 0,
    counted: "",
    wrong: {},
    finished: false,
    startedAt: null,
    endedAt: null,
    errorCount: 0,
    inputCount: 0,
    correctCount: 0,
  };
}

export function applyCopyInput(
  state: CopySessionState,
  chars: readonly string[],
  rawText: string,
  now: number,
): CopyInputTransition {
  const unchanged: CopyInputTransition = { state, dayCharsAdded: 0, completionsAdded: 0 };
  if (state.total <= 0 || state.pos >= state.total) return unchanged;
  let pos = state.pos;
  let counted = state.counted;
  let wrong = state.wrong;
  let finished = state.finished;
  let completions = state.completions;
  let startedAt = state.startedAt;
  let endedAt = state.endedAt;
  let errorCount = state.errorCount;
  let inputCount = state.inputCount;
  let correctCount = state.correctCount;
  let dayCharsAdded = 0;
  let completionsAdded = 0;
  let changed = false;

  for (const ch of Array.from(rawText)) {
    if (isWhitespaceChar(ch)) continue;
    if (pos >= state.total) break;
    changed = true;
    if (startedAt === null) startedAt = now;
    const expected = chars[pos] ?? "";
    const correct = ch === expected;
    inputCount += 1;
    if (correct) {
      correctCount += 1;
      if (!countedBit(counted, pos)) {
        counted = setCountedBit(counted, pos);
        dayCharsAdded += 1;
      }
      if (wrong[pos] !== undefined) {
        if (wrong === state.wrong) wrong = { ...wrong };
        delete wrong[pos];
      }
    } else {
      errorCount += 1;
      if (wrong === state.wrong) wrong = { ...wrong };
      wrong[pos] = ch;
    }
    pos += 1;
    if (pos >= state.total) {
      if (!finished) {
        finished = true;
        completions += 1;
        completionsAdded += 1;
      }
      endedAt = now;
    }
  }

  if (!changed) return unchanged;
  return {
    state: {
      ...state,
      pos,
      counted,
      wrong,
      finished,
      completions,
      startedAt,
      endedAt,
      errorCount,
      inputCount,
      correctCount,
    },
    dayCharsAdded,
    completionsAdded,
  };
}

export function applyCopyBackspace(state: CopySessionState): CopySessionState {
  if (state.pos <= 0) return state;
  const nextPos = state.pos - 1;
  let wrong = state.wrong;
  if (wrong[nextPos] !== undefined) {
    wrong = { ...wrong };
    delete wrong[nextPos];
  }
  return { ...state, pos: nextPos, wrong, endedAt: null };
}

export function copyElapsedMs(state: CopySessionState, now: number): number {
  if (state.startedAt === null) return 0;
  const end = state.endedAt ?? now;
  return Math.max(0, end - state.startedAt);
}

export function copyCorrectChars(state: CopySessionState): number {
  let wrongCount = 0;
  for (const key of Object.keys(state.wrong)) {
    if (Number(key) < state.pos) wrongCount += 1;
  }
  return Math.max(0, state.pos - wrongCount);
}

export function copySpeedPerMinute(state: CopySessionState, now: number): number {
  const elapsed = copyElapsedMs(state, now);
  if (elapsed <= 0) return 0;
  return Math.round((copyCorrectChars(state) * 60_000) / elapsed);
}

export function copyAccuracyPercent(state: CopySessionState): number {
  if (state.inputCount <= 0) return 0;
  return Math.round((state.correctCount * 100) / state.inputCount);
}

export function copyProgressPercent(pos: number, total: number): number {
  if (total <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, pos / total));
  return Math.floor(ratio * 100);
}

export function copySampleStatus(record: CopySampleRecord | null | undefined): CopySampleStatus {
  if (record === null || record === undefined) return "未开始";
  if (record.total > 0 && record.pos >= record.total) return "已完成";
  return record.pos > 0 ? "抄写中" : "未开始";
}

export function copySampleCompleted(record: CopySampleRecord | null | undefined): boolean {
  return record !== null && record !== undefined && record.total > 0 && record.pos >= record.total;
}

export function ensureCopySample(
  store: CopyStoreData,
  sampleId: string,
  chars: readonly string[],
): CopyEnsureResult {
  const total = chars.length;
  const existing = store.samples[sampleId];
  const base: CopySampleRecord =
    existing ?? { pos: 0, total, counted: "", completions: 0, finished: false };
  const pos = Math.min(nonNegativeInt(base.pos), total);
  const counted = base.counted.slice(0, total);
  const record: CopySampleRecord = { ...base, pos, total, counted };
  const changed =
    existing === undefined ||
    existing.total !== total ||
    existing.pos !== pos ||
    existing.counted !== counted;
  if (!changed) return { store, record, changed: false };
  return {
    store: { ...store, samples: { ...store.samples, [sampleId]: record } },
    record,
    changed: true,
  };
}

export function withCopySampleRecord(
  store: CopyStoreData,
  sampleId: string,
  record: CopySampleRecord,
): CopyStoreData {
  return { ...store, samples: { ...store.samples, [sampleId]: record } };
}

export function applyCopyInputToStore(
  store: CopyStoreData,
  sampleId: string,
  transition: CopyInputTransition,
  dateKey: string,
): CopyStoreData {
  let next = store;
  if (transition.dayCharsAdded > 0) {
    const previous = nonNegativeInt(next.days[dateKey]);
    next = { ...next, days: { ...next.days, [dateKey]: previous + transition.dayCharsAdded } };
  }
  if (transition.completionsAdded > 0) {
    next = {
      ...next,
      completions: nonNegativeInt(next.completions) + transition.completionsAdded,
    };
  }
  return withCopySampleRecord(next, sampleId, copySessionRecord(transition.state));
}

export function resetCopySampleProgress(store: CopyStoreData, sampleId: string): CopyStoreData {
  const existing = store.samples[sampleId];
  if (existing === undefined) return store;
  return withCopySampleRecord(store, sampleId, {
    ...existing,
    pos: 0,
    counted: "",
    finished: false,
  });
}

export function removeCopySampleFromStore(store: CopyStoreData, sampleId: string): CopyStoreData {
  if (!(sampleId in store.samples)) return store;
  const samples = { ...store.samples };
  delete samples[sampleId];
  return { ...store, samples };
}

export function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayCopyChars(days: Record<string, number>, dateKey: string): number {
  return nonNegativeInt(days[dateKey]);
}

export function totalCopyChars(days: Record<string, number>): number {
  let total = 0;
  for (const value of Object.values(days)) total += nonNegativeInt(value);
  return total;
}

export function copyStoreSummary(store: CopyStoreData, todayKey: string): CopyStoreSummary {
  return {
    todayChars: todayCopyChars(store.days, todayKey),
    totalChars: totalCopyChars(store.days),
    completions: nonNegativeInt(store.completions),
  };
}
