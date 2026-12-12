import type {
  ChatSessionSummary,
  ContextReport,
  ContextSessionType,
  ContextTextKind,
} from "@whispering233/ai-editor-shared";
import { asRecord, CONTEXT_SESSION_TYPES } from "@whispering233/ai-editor-shared";

export function emptyContextSessions(): Record<ContextSessionType, ChatSessionSummary[]> {
  return Object.fromEntries(CONTEXT_SESSION_TYPES.map((type) => [type, [] as ChatSessionSummary[]])) as Record<
    ContextSessionType,
    ChatSessionSummary[]
  >;
}

export interface LayerShare {
  key: "system" | "tools" | "messages";
  label: string;
  chars: number;
  percent: number;
}

export function formatChars(chars: number): string {
  const digits = String(Math.max(0, Math.trunc(chars)));
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function layerShares(report: ContextReport): LayerShare[] {
  const messages = Math.max(0, report.totals.chars - report.system.chars - report.tools.chars);
  const layers: Array<{ key: LayerShare["key"]; label: string; chars: number }> = [
    { key: "system", label: "系统提示", chars: report.system.chars },
    { key: "tools", label: "工具声明", chars: report.tools.chars },
    { key: "messages", label: "历史消息", chars: messages },
  ];
  const total = layers.reduce((sum, layer) => sum + layer.chars, 0);
  const shares = layers.map((layer) => ({
    ...layer,
    percent: total === 0 ? 0 : Math.round((layer.chars / total) * 100),
  }));
  const delta = (total === 0 ? 0 : 100) - shares.reduce((sum, share) => sum + share.percent, 0);
  if (delta !== 0) {
    const biggest = shares.reduce((a, b) => (b.chars > a.chars ? b : a), shares[0]!);
    biggest.percent += delta;
  }
  return shares;
}

export function sessionLabel(
  type: ContextSessionType,
  session: Pick<ChatSessionSummary, "name" | "lastMessage" | "updatedAt">,
): string {
  if (type === "deduction") return `推演 · ${formatMonthDayHourMinute(session.updatedAt)}`;
  if (type === "completion") return `补全 · ${formatMonthDayHourMinute(session.updatedAt)}`;
  const name = session.name?.trim();
  if (name !== undefined && name !== "") return name;
  const last = session.lastMessage.trim();
  return last === "" ? "未命名会话" : last;
}

export function formatMonthDayHourMinute(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function contextSessionKey(type: ContextSessionType, id: string): string {
  return `${type}:${id}`;
}

export function splitContextSessionKey(key: string): { type: ContextSessionType; id: string } | null {
  const index = key.indexOf(":");
  if (index <= 0) return null;
  const rawType = key.slice(0, index);
  const id = key.slice(index + 1);
  if (id === "") return null;
  const type = CONTEXT_SESSION_TYPES.find((candidate) => candidate === rawType);
  return type === undefined ? null : { type, id };
}

export function firstContextSessionKey(sessions: Record<ContextSessionType, { id: string }[]>): string | null {
  for (const type of CONTEXT_SESSION_TYPES) {
    const first = sessions[type][0];
    if (first !== undefined) return contextSessionKey(type, first.id);
  }
  return null;
}

export function layerPercentOf(chars: number, layerChars: number): number {
  if (layerChars <= 0) return 0;
  return Math.round((Math.max(0, chars) / layerChars) * 100);
}

export function sortToolsByChars<T extends { chars: number; name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => b.chars - a.chars || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function asJsonObject(text: string): object | null {
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return null;
  }
}

export function prettyToolText(text: string): string {
  let from = text.length;
  for (;;) {
    const at = text.lastIndexOf("\n\n", from);
    if (at < 0) return text;
    const head = text.slice(0, at);
    const tail = text.slice(at + 2);
    const parsed = asJsonObject(tail);
    if (parsed !== null) return `${head}\n\n${JSON.stringify(parsed, null, 2)}`;
    from = at - 1;
  }
}

export function prettyTurnText(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const match = /^\[调用 (.+?)\] (\{.*\})$/.exec(line);
      if (match === null) return line;
      const parsed = asJsonObject(match[2]!);
      return parsed === null ? line : `[调用 ${match[1]}]\n${JSON.stringify(parsed, null, 2)}`;
    })
    .join("\n");
}

export function prettyContextText(kind: ContextTextKind, text: string): string {
  if (kind === "tool") return prettyToolText(text);
  if (kind === "turn") return prettyTurnText(text);
  return text;
}
